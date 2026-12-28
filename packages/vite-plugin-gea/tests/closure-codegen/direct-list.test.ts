import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { GEA_DIRTY } from '../../../gea/src/runtime/dirty-symbols'
import { GEA_PROXY_RAW } from '../../../gea/src/runtime/symbols'
import { flushMicrotasks, installDom } from '../../../../tests/helpers/jsdom-setup'
import {
  buildEvalPrelude,
  compileJsxComponent,
  loadRuntimeModules,
  mergeEvalBindings,
  transformGeaSourceToEvalBody,
} from '../helpers/compile'

const source = `import { Store } from '@geajs/core'
interface Parcel { code: string; mass: number; ready: boolean }
class Depot extends Store {
  parcels: Parcel[] = []
  selected = ''
  add(...items: Parcel[]) { return this.parcels.push(...items) }
  ready() {
    for (let i = 0; i < this.parcels.length; ++i) this.parcels[i].ready = true
  }
  weigh() {
    const packages = this.parcels
    for (let slot = 1; slot < packages.length; slot += 3) {
      packages[slot].mass *= 2
    }
  }
  weighOthers() {
    for (let i = 0; i < this.parcels.length; i += 3) this.parcels[i].mass *= 2
  }
  increment() { for (const parcel of this.parcels) parcel.mass++ }
  incrementAlias() {
    const shipment = this.parcels
    for (const parcel of shipment) parcel.mass++
  }
  adjust(by: number) { for (const parcel of this.parcels) parcel.mass += by }
  reverseReady() { for (const parcel of this.parcels) parcel.ready = !parcel.ready }
  renumber() {
    for (let i = 0; i < this.parcels.length; ++i) this.parcels[i].code += 'A'
  }
  move(a: number, b: number) {
    const rack = this.parcels
    const saved = rack[a]
    rack[a] = rack[b]
    rack[b] = saved
  }
  replaceAndTrim(parcel: Parcel) {
    const rack = this.parcels
    rack[0] = parcel
    rack.length--
  }
  pick(code: string) { this.selected = code }
  dispatch(position: number) { return this.parcels.splice(position, 1) }
  first() { const rack = this.parcels; return rack[0] }
}
export default new Depot()`

const ui = `import { Component } from '@geajs/core'
import depot from './depot'
export default class Rack extends Component {
  template() {
    return <ol>{depot.parcels.map((pkg, index) =>
      <li key={pkg.code}>
        <button click={() => depot.pick(pkg.code)}>{pkg.code}</button>
        <span>{pkg.mass}</span>
        <em>{pkg.ready}</em>
        <button click={() => depot.dispatch(index)}><b>send</b></button>
      </li>)}</ol>
  }
}`

const parcels = () => ['a', 'b', 'c', 'd', 'e'].map((code, index) => ({ code, mass: index + 1, ready: false }))

async function fixture(t: TestContext, template = ui) {
  t.after(installDom())
  const [{ default: Component }] = await loadRuntimeModules('direct-list')
  const bindings = mergeEvalBindings({})
  const code = await transformGeaSourceToEvalBody(source, '/depot.ts')
  // The values that the stores hand out are made in the runtime. Count
  // those made for a parcel, and for an array. A list reads its array
  // through the store, so the array has its value from the first list on.
  const created: object[] = []
  const madeForRows = () => created.filter((made) => !Array.isArray(made))
  const real = globalThis.Proxy
  globalThis.Proxy = new real(real, {
    construct(target, args) {
      const made = args[0]
      if (Array.isArray(made) || (made && 'code' in made)) created.push(made)
      return Reflect.construct(target, args)
    },
  })
  t.after(() => {
    globalThis.Proxy = real
  })
  const depot = new Function(
    ...Object.keys(bindings),
    '"use strict";\n' + buildEvalPrelude() + code.replace('export default __store', 'return __store'),
  )(...Object.values(bindings))
  const Rack = await compileJsxComponent(template, '/Rack.tsx', 'Rack', { Component, depot })
  function render() {
    const app = new Rack()
    const root = document.createElement('main')
    document.body.appendChild(root)
    app.render(root)
    const cells = (selector: string) => Array.from(root.querySelectorAll(selector), (el) => el.textContent)
    return {
      app,
      root,
      labels: () => cells('li>button:first-child'),
      amounts: () => cells('span'),
      flags: () => cells('em'),
    }
  }
  return { depot, render, created, madeForRows }
}

test('direct updates, indexed assignments, appends and removal make no value for a row until one escapes', async (t) => {
  const { depot, render, created, madeForRows } = await fixture(t)
  const rack = render()
  assert.equal(depot.add(...parcels()), 5)
  await flushMicrotasks()
  assert.deepEqual(rack.amounts(), ['1', '2', '3', '4', '5'])
  depot.weigh()
  assert.deepEqual(rack.amounts(), ['1', '2', '3', '4', '5'])
  await flushMicrotasks()
  assert.deepEqual(rack.amounts(), ['1', '4', '3', '4', '10'])
  depot.ready()
  await flushMicrotasks()
  assert.equal(new Set(rack.flags()).size, 1)
  const first = rack.root.querySelector('li')
  depot.move(0, 3)
  await flushMicrotasks()
  assert.deepEqual(rack.labels(), ['d', 'b', 'c', 'a', 'e'])
  assert.equal(rack.root.querySelectorAll('li')[3], first)
  const actions = rack.root.querySelectorAll('b')
  actions[0].click()
  // The DOM still contains the first button. Its row is already gone.
  actions[0].click()
  actions[1].click()
  await flushMicrotasks()
  assert.deepEqual(rack.labels(), ['c', 'a', 'e'])
  assert.equal(depot.dispatch(0)[0].code, 'c')
  await flushMicrotasks()
  assert.deepEqual(rack.labels(), ['a', 'e'])
  assert.deepEqual(madeForRows(), [])
  const row = depot.first()
  row.mass = 31
  await flushMicrotasks()
  assert.deepEqual(rack.amounts(), ['31', '10'])
  assert.equal(created.length, 2)
  rack.app.dispose()
})

test('a list over the field is told once for each round of writes, whoever else observes the store', async (t) => {
  const { depot, render } = await fixture(t)
  depot.parcels = parcels()
  const deliveries: string[] = []
  const off = depot.observe('parcels', () => deliveries.push('list'), GEA_PROXY_RAW)
  const other = render()
  depot.increment()
  await flushMicrotasks()
  assert.deepEqual(deliveries, ['list'])
  other.app.dispose()
  depot.increment()
  await flushMicrotasks()
  assert.deepEqual(deliveries, ['list', 'list'])

  const listener = () => deliveries.push('public')
  const stop = depot.observe('parcels', listener)
  const duplicate = depot.observe('parcels', listener)
  const root = depot.observe('', () => deliveries.push('root'))
  const scalar = depot.observe('selected', () => {})
  stop()
  duplicate()
  stop()
  depot.increment()
  await flushMicrotasks()
  // The handlers of the application are called before the page is brought up to date.
  assert.deepEqual(deliveries, ['list', 'list', 'root', 'list'])
  root()
  depot.increment()
  await flushMicrotasks()
  assert.deepEqual(deliveries.slice(4), ['list'])
  scalar()
  depot.dispatch(0)
  await flushMicrotasks()
  assert.deepEqual(deliveries.slice(5), ['list'])
  off()
  depot.increment()
  await flushMicrotasks()
  assert.equal(deliveries.length, 6)
})

test('a write after the last view unmounts does not produce records for future listeners', async (t) => {
  const { depot, render } = await fixture(t)
  depot.parcels = parcels()
  const rack = render()
  rack.app.dispose()
  depot.increment()
  const calls: string[] = []
  const off = depot.observe('parcels', () => calls.push('later'))
  await flushMicrotasks()
  assert.deepEqual(calls, [])
  const next = render()
  assert.deepEqual(
    next.amounts(),
    parcels().map((p) => String(p.mass + 1)),
  )
  depot.increment()
  await flushMicrotasks()
  assert.deepEqual(calls, ['later'])
  assert.deepEqual(
    next.amounts(),
    parcels().map((p) => String(p.mass + 2)),
  )
  off()
  next.app.dispose()
})

test('repeated writes to the same rows reach a list once, with the rows as they stand', async (t) => {
  const { depot } = await fixture(t)
  depot.parcels = parcels()
  const deliveries: unknown[] = []
  const off = depot.observe(
    'parcels',
    (rows: any[], changes: any[]) =>
      deliveries.push([rows.map((row) => row.mass), [...new Set(changes.map((c) => c.row.code))]]),
    GEA_PROXY_RAW,
  )
  depot.increment()
  depot.incrementAlias()
  depot.increment()
  assert.deepEqual(deliveries, [])
  await flushMicrotasks()
  assert.deepEqual(deliveries, [
    [
      [4, 5, 6, 7, 8],
      ['a', 'b', 'c', 'd', 'e'],
    ],
  ])
  depot.weigh()
  depot.weigh()
  await flushMicrotasks()
  assert.deepEqual(deliveries[1], [
    [4, 20, 6, 7, 32],
    ['b', 'e'],
  ])
  off()
})

test('a handler of the application receives each previous and next value across repeated rounds of writes', async (t) => {
  const { depot, render } = await fixture(t)
  depot.parcels = parcels()
  const rack = render()
  const records: any[] = []
  const off = depot.observe('parcels', (_: unknown, changes: any[]) => records.push(...changes))
  depot.weigh()
  depot.weigh()
  depot.weigh()
  assert.equal(records.length, 0)
  await flushMicrotasks()
  assert.deepEqual(
    records.map((c) => [c.row.code, c.previousValue, c.newValue]),
    [
      ['b', 2, 4],
      ['e', 5, 10],
      ['b', 4, 8],
      ['e', 10, 20],
      ['b', 8, 16],
      ['e', 20, 40],
    ],
  )
  for (const c of records) {
    assert.equal(c.target, depot)
    assert.equal(c.type, 'update')
    assert.equal(c.field, 'mass')
    assert.deepEqual(c.pathParts, ['parcels'])
  }
  assert.deepEqual(rack.amounts(), ['1', '16', '3', '4', '40'])

  // A handler hears of what is written after it was passed to `observe`,
  // whatever observed the store before it.
  const later: any[] = []
  depot.weigh()
  const stop = depot.observe('parcels', (_: unknown, changes: any[]) => later.push(...changes))
  depot.weigh()
  await flushMicrotasks()
  assert.deepEqual(
    later.map((c) => [c.row.code, c.previousValue, c.newValue]),
    [
      ['b', 32, 64],
      ['e', 80, 160],
    ],
  )
  assert.equal(records.length, 10)
  stop()
  off()
  rack.app.dispose()
})

test('equal-sized edits to disjoint rows, mixed writes and removal keep every view current', async (t) => {
  const { depot, render } = await fixture(t)
  depot.parcels = parcels()
  const first = render()
  depot.weigh()
  depot.weighOthers()
  await flushMicrotasks()
  assert.deepEqual(first.amounts(), ['2', '4', '3', '8', '10'])
  depot.increment()
  depot.increment()
  depot.reverseReady()
  depot.dispatch(2)
  const second = render()
  await flushMicrotasks()
  assert.deepEqual(first.amounts(), ['4', '6', '10', '12'])
  assert.deepEqual(second.amounts(), first.amounts())
  assert.deepEqual(first.flags(), second.flags())
  first.app.dispose()
  depot.increment()
  depot.increment()
  await flushMicrotasks()
  assert.deepEqual(second.amounts(), ['6', '8', '12', '14'])
  second.app.dispose()
})

test('a handler of the whole store receives complete update and removal records in mutation order', async (t) => {
  const { depot, render } = await fixture(t)
  depot.parcels = parcels()
  const rack = render()
  const log: any[][] = []
  depot.observe('', (_: unknown, changes: any[]) => log.push(changes))
  depot.weigh()
  depot.dispatch(1)
  assert.equal(log.length, 0)
  await flushMicrotasks()
  assert.equal(log.length, 1)
  assert.deepEqual(
    log[0].map((c) => c.type),
    ['update', 'update', 'remove'],
  )
  assert.deepEqual(
    log[0].slice(0, 2).map((c) => [c.field, c.previousValue, c.newValue]),
    [
      ['mass', 2, 4],
      ['mass', 5, 10],
    ],
  )
  for (const c of log[0]) {
    assert.equal(c.target, depot)
    assert.deepEqual(c.pathParts, ['parcels'])
  }
  assert.equal(log[0][2].start, 1)
  assert.deepEqual(rack.amounts(), ['1', '3', '4', '10'])
  rack.app.dispose()
})

test('mixed batches, key changes and newly mounted consumers keep each view in sync', async (t) => {
  const { depot, render } = await fixture(t)
  depot.parcels = parcels()
  const a = render()
  depot.renumber()
  await flushMicrotasks()
  assert.deepEqual(a.labels(), ['aA', 'bA', 'cA', 'dA', 'eA'])
  depot.weigh()
  depot.dispatch(0)
  depot.parcels[1].mass = 33
  await flushMicrotasks()
  assert.deepEqual(a.amounts(), ['4', '33', '4', '10'])
  depot.weigh()
  const b = render()
  await flushMicrotasks()
  assert.deepEqual(a.amounts(), ['4', '66', '4', '10'])
  assert.deepEqual(a.amounts(), b.amounts())
  depot.weigh()
  await flushMicrotasks()
  assert.deepEqual(a.amounts(), ['4', '132', '4', '10'])
  assert.deepEqual(a.amounts(), b.amounts())
  depot.dispatch(1)
  a.app.dispose()
  await flushMicrotasks()
  assert.deepEqual(b.amounts(), ['4', '4', '10'])
  b.app.dispose()
})

test('a list mounted after a swap does not exchange the same two rows again on delivery', async (t) => {
  const { depot, render } = await fixture(t)
  depot.parcels = parcels()
  const original = render()
  depot.move(1, 4)
  const late = render()
  assert.deepEqual(late.labels(), ['a', 'e', 'c', 'd', 'b'])
  await flushMicrotasks()
  assert.deepEqual(original.labels(), ['a', 'e', 'c', 'd', 'b'])
  assert.deepEqual(late.labels(), original.labels())
  depot.move(1, 3)
  await flushMicrotasks()
  assert.deepEqual(original.labels(), ['a', 'd', 'c', 'e', 'b'])
  assert.deepEqual(late.labels(), original.labels())
  original.app.dispose()
  late.app.dispose()
})

test('shortening a local array alias still notifies the view when an indexed write is a no-op', async (t) => {
  const { depot, render } = await fixture(t)
  depot.parcels = parcels()
  const rack = render()
  depot.replaceAndTrim(depot.parcels[0])
  await flushMicrotasks()
  assert.deepEqual(rack.labels(), ['a', 'b', 'c', 'd'])
  rack.app.dispose()
})

test('mixed edits and reorders update every view of a row with a reactive expression', async (t) => {
  const { depot, render } = await fixture(t, ui.replace('{pkg.ready}', '{String(pkg.ready)}'))
  depot.parcels = parcels()
  const a = render()
  const b = render()
  const first = a.root.querySelector('li')
  depot.adjust(1)
  depot.parcels = depot.parcels.slice().reverse()
  depot.dispatch(1)
  await flushMicrotasks()
  assert.deepEqual(a.amounts(), ['6', '4', '3', '2'])
  assert.deepEqual(a.amounts(), b.amounts())
  assert.equal(first, a.root.querySelector('li:last-child'))
  depot.reverseReady()
  depot.move(0, 3)
  await flushMicrotasks()
  assert.deepEqual(a.flags(), ['true', 'true', 'true', 'true'])
  assert.deepEqual(a.flags(), b.flags())
  assert.deepEqual(a.labels(), ['a', 'c', 'b', 'e'])
  assert.deepEqual(a.labels(), b.labels())
  a.app.dispose()
  b.app.dispose()
})

test('disposing a view with an edit pending leaves the record for a handler of the application', async (t) => {
  const { depot, render } = await fixture(t)
  depot.parcels = parcels()
  const rack = render()
  const log: any[] = []
  depot.observe('parcels', (_: unknown, changes: any[]) => log.push(...changes))
  depot.dispatch(0)
  rack.app.dispose()
  await flushMicrotasks()
  assert.equal(log.length, 1)
  assert.deepEqual([log[0].type, log[0].start, log[0].count], ['remove', 0, 1])
})

for (const value of ['n.mass', 'String(n.mass)']) {
  test(`shared handlers see a same-key replacement when displaying ${value}`, async (t) => {
    const { depot } = await fixture(t)
    const [{ default: Component }] = await loadRuntimeModules('direct-event')
    const Shelf = await compileJsxComponent(
      `import { Component } from '@geajs/core'
    import depot from './depot'
    export default class Shelf extends Component {
      template() {
        return <ul>{depot.parcels.map((n, e) => <li key={n.code}>
          <button click={(ev) => depot.pick(ev.type + e + ':' + n.mass)}>{${value}}</button>
        </li>)}</ul>
      }
    }`,
      '/Shelf.tsx',
      'Shelf',
      { Component, depot },
    )
    depot.parcels = parcels()
    const root = document.createElement('main')
    document.body.appendChild(root)
    const app = new Shelf()
    app.render(root)
    const button = root.querySelectorAll('button')[1]
    depot.parcels[1] = { code: 'b', mass: 13, ready: false }
    await flushMicrotasks()
    assert.equal(root.querySelectorAll('button')[1], button)
    button.click()
    assert.equal(depot.selected, 'click1:13')
    app.dispose()
  })
}

test('for-of loops handle flags, increments, parameters and partial writes on error', async (t) => {
  const { depot, render, madeForRows } = await fixture(t)
  const items = parcels()
  depot.parcels = items
  const rack = render()
  depot.increment()
  await flushMicrotasks()
  assert.deepEqual(rack.amounts(), ['2', '3', '4', '5', '6'])
  depot.adjust(-2)
  await flushMicrotasks()
  assert.deepEqual(rack.amounts(), ['0', '1', '2', '3', '4'])
  depot.reverseReady()
  await flushMicrotasks()
  assert.ok(items.every((item) => item.ready))
  assert.deepEqual(madeForRows(), [])
  Object.defineProperty(items[2], 'mass', { writable: false })
  assert.throws(() => depot.increment(), TypeError)
  await flushMicrotasks()
  assert.deepEqual(rack.amounts(), ['1', '2', '2', '3', '4'])
  rack.app.dispose()
})

test('for-of preserves a custom iterator, its receiver, and writes before an error', async (t) => {
  const { depot, render } = await fixture(t)
  const items = parcels()
  depot.parcels = items
  const rack = render()
  let reads = 0
  let receiver: unknown
  Object.defineProperty(items, Symbol.iterator, {
    get() {
      reads++
      return function* () {
        receiver = this
        this[0].mass += 10
        yield this[3]
        yield this[1]
        throw new Error('incomplete shipment')
      }
    },
  })
  assert.throws(() => depot.increment(), /incomplete shipment/)
  await flushMicrotasks()
  assert.equal(reads, 1)
  assert.equal(receiver, depot.parcels)
  assert.deepEqual(rack.amounts(), ['11', '3', '3', '5', '5'])
  assert.throws(() => depot.incrementAlias(), /incomplete shipment/)
  await flushMicrotasks()
  assert.equal(reads, 2)
  assert.equal(receiver, depot.parcels)
  assert.deepEqual(rack.amounts(), ['21', '4', '3', '6', '5'])
  rack.app.dispose()
})

async function compileEdits(actions: string) {
  const code = await transformGeaSourceToEvalBody(
    `import { Store } from '@geajs/core'
    class Ledger extends Store {
      lines: {units:number}[] = []
      status = ''
      ${actions}
    }
    export default new Ledger()`,
    '/ledger.ts',
  )
  const bindings = mergeEvalBindings({})
  const ledger = new Function(
    ...Object.keys(bindings),
    '"use strict";\n' + buildEvalPrelude() + code.replace('export default __store', 'return __store'),
  )(...Object.values(bindings))
  return { ledger, code }
}

test('repeated indexed edits share a loop and preserve the counter, bounds and captured arrays', async (t) => {
  t.after(installDom())
  const { ledger, code } = await compileEdits(`
    count() {
      const current = this.lines
      for (let i = 0; i < current.length; i++) current[i].units = i
    }
    grow() { for (let i = 1; i < this.lines.length; i += 2) this.lines[i].units += i }
    settle(items) {
      const original = this.lines
      this.lines = items
      for (let i = 0; i < original.length; i++) original[i].units = 0
    }`)
  assert.match(code, /__editRows/)
  assert.doesNotMatch(code, /Symbol\.iterator/)
  const lines = Array.from({ length: 5 }, () => ({ units: 10 }))
  ledger.lines = lines
  ledger.count()
  assert.deepEqual(
    lines.map((row) => row.units),
    [0, 1, 2, 3, 4],
  )
  ledger.grow()
  assert.deepEqual(
    lines.map((row) => row.units),
    [0, 2, 2, 6, 4],
  )
  ledger.settle([{ units: 9 }])
  assert.deepEqual(
    lines.map((row) => row.units),
    [0, 0, 0, 0, 0],
  )
  assert.equal(ledger.lines[0].units, 9)
})

test('an iterator-only store omits index handling and assigning a value skips the custom field getter', async (t) => {
  t.after(installDom())
  const { ledger, code } = await compileEdits(`
    reset(amount:number) { for(const line of this.lines) line.units = amount }
    increment() { for(const line of this.lines) line.units++ }
    settle(items) {
      const original = this.lines
      this.lines = items
      for(const line of original) line.units++
    }`)
  assert.match(code, /__editRows/)
  const lines = [{ units: 5 }, { units: 10 }]
  ledger.lines = lines
  ledger.reset(0)
  ledger.increment()
  ledger.settle([{ units: 4 }])
  assert.deepEqual(
    lines.map((row) => row.units),
    [2, 2],
  )
  assert.equal(ledger.lines[0].units, 4)
  const captured: number[] = []
  class CustomList extends Array {
    *[Symbol.iterator]() {
      yield {
        get units(): number {
          throw new Error('an assignment should only write')
        },
        set units(value: number) {
          captured.push(value)
        },
      }
    }
  }
  ledger.lines = new CustomList()
  ledger.reset(12)
  assert.deepEqual(captured, [12])
})

test('shared handlers keep writes reactive and do not expose raw row references', async (t) => {
  const { depot, created, madeForRows } = await fixture(t)
  const [{ default: Component }] = await loadRuntimeModules('direct-write')
  const escaped: unknown[] = []
  depot.save = (item: unknown) => escaped.push(item)
  const Shelf = await compileJsxComponent(
    `import { Component } from '@geajs/core'
    import depot from './depot'
    export default class Shelf extends Component {
      template() {
        return <ul>{depot.parcels.map((pkg, i) => <li key={pkg.code}>
          <button click={() => pkg.mass++}>{pkg.mass}</button>
          <a click={() => depot.save(pkg)}>save</a>
        </li>)}</ul>
      }
    }`,
    '/Shelf.tsx',
    'Shelf',
    { Component, depot },
  )
  depot.parcels = parcels()
  const root = document.createElement('main')
  document.body.appendChild(root)
  const app = new Shelf()
  app.render(root)
  const button = root.querySelectorAll('button')[1]
  assert.equal(button.textContent, '2')
  assert.deepEqual(madeForRows(), [])
  button.click()
  await flushMicrotasks()
  assert.equal(button.textContent, '3')
  root.querySelectorAll('a')[1].click()
  assert.equal(escaped[0], depot.parcels[1])
  assert.equal(created.length, 2)
  app.dispose()
})

test('filtering a tracked list preserves row identity and one notification per later write', async (t) => {
  const { depot, render } = await fixture(t)
  depot.parcels = parcels()
  const rack = render()
  const keep = depot.parcels[2]
  depot.parcels = depot.parcels.filter((x: { code: string }) => x.code !== 'a')
  await flushMicrotasks()
  assert.equal(depot.parcels[1], keep)
  const records: unknown[] = []
  depot.observe('parcels', (_: unknown, changes: unknown[]) => records.push(...changes))
  keep.mass = 8
  await flushMicrotasks()
  assert.deepEqual(rack.amounts(), ['2', '8', '4', '5'])
  assert.equal(records.length, 1)
  rack.app.dispose()
})

test('public splices retain the distinction between an omitted and undefined count', async (t) => {
  const { depot, render } = await fixture(t)
  depot.parcels = parcels()
  const rack = render()
  const rows = depot.parcels
  assert.deepEqual(rows.splice(), [])
  assert.deepEqual(rows.splice(2, undefined), [])
  assert.deepEqual(
    rows.splice(3).map((r: { code: string }) => r.code),
    ['d', 'e'],
  )
  await flushMicrotasks()
  assert.deepEqual(rack.labels(), ['a', 'b', 'c'])
  assert.equal(rows.splice(-2, 1)[0].code, 'b')
  await flushMicrotasks()
  assert.deepEqual(rack.labels(), ['a', 'c'])
  const replacement = { code: 'd', ready: false, mass: 18 }
  rows.splice(0, 1, replacement)
  await flushMicrotasks()
  assert.deepEqual(rack.labels(), ['d', 'c'])
  assert.deepEqual(rack.amounts(), ['18', '3'])
  rack.app.dispose()
})

test('a same-key replacement refreshes every field even when one new field is also dirty', async (t) => {
  const { depot, render } = await fixture(t)
  depot.parcels = parcels()
  const rack = render()
  const node = rack.root.querySelector('li')
  depot.parcels = parcels().map((item) => ({ ...item, mass: 11 }))
  depot.parcels[0].ready = true
  await flushMicrotasks()
  assert.equal(rack.root.querySelector('li'), node)
  assert.deepEqual(rack.amounts(), ['11', '11', '11', '11', '11'])
  rack.app.dispose()
})

test('interleaved list actions preserve the data, DOM and remaining keyed elements', async (t) => {
  const { depot, render } = await fixture(t)
  const data = parcels()
  depot.parcels = parcels()
  const rack = render()
  let serial = 0
  let seed = 127
  const rand = (n: number) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n
  const history: unknown[] = []
  for (let turn = 0; turn < 240; turn++) {
    const before = new Map(
      Array.from(rack.root.querySelectorAll('li'), (el) => [el.querySelector('button')!.textContent, el]),
    )
    const steps = rand(5) + 1
    for (let k = 0; k < steps; k++) {
      const n = data.length
      const op = n ? rand(13) : 0,
        i = rand(n || 1),
        j = rand(n || 1)
      history.push([turn, op, i, j])
      if (op === 0 || op === 1 || op === 2) {
        const parcel = { code: 'k' + serial++, mass: rand(100), ready: false }
        data.push(parcel)
        depot.add({ ...parcel })
      } else if (op === 3) {
        data.splice(i, 1)
        depot.dispatch(i)
      } else if (op === 4) {
        for (let l = 1; l < n; l += 3) data[l].mass *= 2
        depot.weigh()
      } else if (op === 5) {
        ;[data[i], data[j]] = [data[j], data[i]]
        depot.move(i, j)
      } else if (op === 6) {
        data[i] = { ...data[i], mass: rand(100) }
        depot.parcels[i] = { ...data[i] }
      } else if (op === 7) {
        data[i].mass++
        depot.parcels[i].mass++
      } else if (op === 8) {
        for (const row of data) row.ready = !row.ready
        depot.reverseReady()
      } else if (op === 9) {
        for (const row of data) row.mass += 1
        depot.adjust(1)
      } else if (op === 10) {
        for (const row of data) row.code += 'A'
        depot.renumber()
      } else if (op === 11) {
        data.splice(i, 2)
        depot.parcels.splice(i, 2)
      } else {
        for (const row of data) row.mass = rand(100)
        depot.parcels = data.map((item) => ({ ...item }))
      }
    }
    await flushMicrotasks()
    const trace = JSON.stringify(history.slice(-6))
    assert.deepEqual(
      rack.labels(),
      data.map((x) => x.code),
      trace,
    )
    assert.deepEqual(
      rack.amounts(),
      data.map((x) => String(x.mass)),
      trace,
    )
    for (const node of rack.root.querySelectorAll('li')) {
      const id = node.querySelector('button')!.textContent
      if (before.has(id)) assert.equal(node, before.get(id), trace)
    }
  }
  rack.app.dispose()
})

test('a replacement also refreshes rows that exceed the field mask width', async (t) => {
  const { depot } = await fixture(t)
  const [{ default: Component }] = await loadRuntimeModules('direct-wide')
  const fields = Array.from({ length: 31 }, (_, i) => 'extra' + i)
  const Shelf = await compileJsxComponent(
    `import { Component } from '@geajs/core'
    import depot from './depot'
    export default class Shelf extends Component {
      template() {
        return <ul>{depot.parcels.map(pkg => <li key={pkg.code}>
          <b>{pkg.mass}</b>
          ${fields.map((f) => '<i>{pkg.' + f + '}</i>').join('')}
        </li>)}</ul>
      }
    }`,
    '/Shelf.tsx',
    'Shelf',
    { Component, depot },
  )
  const data = (mass: number) => [{ code: 'a', mass, ...Object.fromEntries(fields.map((f) => [f, 0])) }]
  depot.parcels = data(1)
  const root = document.createElement('main')
  document.body.appendChild(root)
  const app = new Shelf()
  app.render(root)
  depot.parcels[0].extra0 = 1
  await flushMicrotasks()
  assert.equal(root.querySelector('i')?.textContent, '1')
  depot.parcels = data(20)
  depot.parcels[0].extra0 = 2
  await flushMicrotasks()
  assert.equal(root.querySelector('i')?.textContent, '2')
  assert.equal(root.querySelector('b')?.textContent, '20')
  app.dispose()
})

async function indexedListFixture(t: TestContext, expression: string, derived?: string, view = ui) {
  t.after(installDom())
  const [{ default: Component }] = await loadRuntimeModules('class-list')
  const bindings = mergeEvalBindings({})
  // Use an exported store to exercise the class runtime, including derived arrays.
  const program = source
    .replace('class Depot', 'export class Depot')
    .replace('  selected =', (derived ? '  get visible() { return ' + derived + ' }\n' : '') + '  selected =')
  const code = await transformGeaSourceToEvalBody(program, '/depot.ts')
  const depot = new Function(
    ...Object.keys(bindings),
    buildEvalPrelude() + code.replace('export default new Depot()', 'return new Depot()'),
  )(...Object.values(bindings))
  const template = view
    .replace('depot.parcels.map', derived ? 'depot.visible.map' : 'depot.parcels.map')
    .replace('{pkg.mass}', expression)
  const Rack = await compileJsxComponent(template, '/Rack.tsx', 'Rack', { Component, depot })
  const root = document.createElement('main')
  document.body.appendChild(root)
  depot.parcels = parcels()
  const app = new Rack()
  app.render(root)
  t.after(() => app.dispose())
  await flushMicrotasks()
  const cells = (selector: string) => Array.from(root.querySelectorAll(selector), (el) => el.textContent)
  return {
    depot,
    root,
    labels: () => cells('li>button:first-child'),
    values: () => cells('span'),
  }
}

test('clicks on rows returned by a getter use their key when the getter returns fresh objects', async (t) => {
  const { root, labels } = await indexedListFixture(t, '{pkg.mass}', 'this.parcels.map(p => ({ ...p }))')
  root.querySelectorAll<HTMLButtonElement>('li>button:last-child')[1].click()
  await flushMicrotasks()
  assert.deepEqual(labels(), ['a', 'c', 'd', 'e'])
})

test('appending to a source list respects the order of the derived list', async (t) => {
  const { depot, labels } = await indexedListFixture(t, '{pkg.mass}', 'this.parcels.slice().reverse()')
  depot.add({ code: 'f', mass: 6, ready: true })
  await flushMicrotasks()
  assert.deepEqual(labels(), ['f', 'e', 'd', 'c', 'b', 'a'])
})

test('row positions follow successive removals, swaps and reordering without replacing surviving nodes', async (t) => {
  const { root, depot, labels, values } = await indexedListFixture(t, '{index + 1}')
  const third = root.querySelectorAll('li')[2]
  depot.dispatch(1)
  depot.dispatch(2)
  await flushMicrotasks()
  assert.deepEqual(labels(), ['a', 'c', 'e'])
  assert.deepEqual(values(), ['1', '2', '3'])
  assert.equal(root.querySelectorAll('li')[1], third)
  depot.move(0, 1)
  await flushMicrotasks()
  assert.deepEqual(labels(), ['c', 'a', 'e'])
  assert.deepEqual(values(), ['1', '2', '3'])
  assert.equal(root.querySelectorAll('li')[0], third)
  depot.parcels = depot.parcels.slice().reverse()
  await flushMicrotasks()
  assert.deepEqual(labels(), ['e', 'a', 'c'])
  assert.deepEqual(values(), ['1', '2', '3'])
  assert.equal(root.querySelectorAll('li')[2], third)
})

test('a shorter splice with an insertion updates the new row as well as removing the old keys', async (t) => {
  const { depot, labels, values } = await indexedListFixture(t, '{pkg.mass}')
  depot.parcels.splice(1, 2, { code: 'z', mass: 55, ready: true })
  await flushMicrotasks()
  assert.deepEqual(labels(), ['a', 'z', 'd', 'e'])
  assert.deepEqual(values(), ['1', '55', '4', '5'])
  depot.parcels.splice(-2, 1)
  await flushMicrotasks()
  assert.deepEqual(labels(), ['a', 'z', 'e'])
})

test('keyed child components keep their identity and receive current positions and records', async (t) => {
  t.after(installDom())
  const [{ default: Component }] = await loadRuntimeModules('row-index-child')
  const Child = await compileJsxComponent(
    `
     import { Component } from '@geajs/core'
     export default class Child extends Component {
       template({ index, row }) { return <li><span>{index + 1}</span><b>{row.text}</b></li> }
     }`,
    '/Child.tsx',
    'Child',
    { Component },
  )
  const Parent = await compileJsxComponent(
    `
    import { Component } from '@geajs/core'
    import Child from './Child'
    export default class Parent extends Component {
      rows = [{ code: 'a', text: 'one' }, { code: 'b', text: 'two' }, { code: 'c', text: 'three' }]
      template() {
        return <ol>{this.rows.map((row, i) => <Child key={row.code} row={row} index={i} />)}</ol>
      }
    }`,
    '/Parent.tsx',
    'Parent',
    { Component, Child },
  )
  const parent = new Parent()
  const root = document.createElement('main')
  document.body.appendChild(root)
  parent.render(root)
  t.after(() => parent.dispose())
  const labels = () => Array.from(root.querySelectorAll('li'), (el) => el.textContent)
  const second = root.querySelectorAll('li')[1]
  assert.deepEqual(labels(), ['1one', '2two', '3three'])
  parent.rows.splice(0, 1)
  await flushMicrotasks()
  assert.deepEqual(labels(), ['1two', '2three'])
  assert.equal(root.querySelectorAll('li')[0], second)
  parent.rows[0] = { code: 'b', text: 'second' }
  await flushMicrotasks()
  assert.deepEqual(labels(), ['1second', '2three'])
  assert.equal(root.querySelectorAll('li')[0], second)
  parent.rows = parent.rows.slice().reverse()
  await flushMicrotasks()
  assert.deepEqual(labels(), ['1three', '2second'])
  assert.equal(root.querySelectorAll('li')[1], second)
  parent.rows = [{ code: 'z', text: 'new' }, parent.rows[1]]
  await flushMicrotasks()
  assert.deepEqual(labels(), ['1new', '2second'])
  assert.equal(root.querySelectorAll('li')[1], second)
  parent.rows = []
  await flushMicrotasks()
  assert.deepEqual(labels(), [])
  parent.rows = [{ code: 'b', text: 'again' }]
  await flushMicrotasks()
  assert.deepEqual(labels(), ['1again'])
  assert.notEqual(root.querySelector('li'), second)
})

test('edits to a retained row still render after assigning a reordered slice to a class store', async (t) => {
  const { root, depot, values } = await indexedListFixture(t, '{pkg.mass}')
  const second = root.querySelectorAll('li')[1]
  const row = depot.parcels[1]
  depot.parcels = depot.parcels.slice().reverse()
  await flushMicrotasks()
  assert.equal(depot.parcels[3], row)
  row.mass = 42
  await flushMicrotasks()
  assert.equal(root.querySelectorAll('li')[3], second)
  assert.deepEqual(values(), ['5', '4', '3', '42', '1'])
})

test('connecting a custom element in a batch can inspect all its sibling rows', async (t) => {
  const view = ui.replace('<span>{pkg.mass}</span>', '<parcel-check>{pkg.mass}</parcel-check>')
  const { depot, render } = await fixture(t, view)
  const sizes: number[] = []
  window.customElements.define(
    'parcel-check',
    class extends window.HTMLElement {
      connectedCallback() {
        sizes.push(this.closest('ol')!.childElementCount)
      }
    },
  )
  const rack = render()
  depot.add(...parcels().slice(0, 3))
  await flushMicrotasks()
  depot.add(...parcels().slice(3))
  await flushMicrotasks()
  assert.deepEqual(sizes, [3, 3, 3, 5, 5])
  rack.app.dispose()
})

// A list that stands beside other content is shown by the list of the
// runtime: the rows that come go in together, before what follows the list.
test('keyed rows beside other content mount and append without disturbing it', async (t) => {
  const view = ui.replace('</ol>', '<li>summary</li></ol>')
  const { depot, render } = await fixture(t, view)
  const rows = parcels()
  depot.add(...rows.slice(0, 2))
  const rack = render()
  const list = rack.root.querySelector('ol')!
  const summary = list.lastElementChild
  const first = list.firstElementChild
  const inserted: number[] = []
  const insert = list.insertBefore.bind(list)
  list.insertBefore = (node, anchor) => {
    inserted.push(node.nodeType)
    return insert(node, anchor)
  }
  depot.add(...rows.slice(2))
  await flushMicrotasks()
  // One fragment with the three rows.
  assert.deepEqual(inserted, [11])
  assert.equal(list.firstElementChild, first)
  assert.equal(list.lastElementChild, summary)
  assert.deepEqual(rack.labels(), ['a', 'b', 'c', 'd', 'e'])
  rack.app.dispose()
})

test('plain rows clone fully populated text even with pending field bits and use independent patch targets', async (t) => {
  const { depot, render } = await fixture(t)
  const rack = render()
  const prototype = window.Node.prototype
  const original = prototype.cloneNode
  const texts: string[][] = []
  const models = new Set<Node>()
  prototype.cloneNode = function (deep) {
    if (this.nodeName === 'LI') {
      models.add(this)
      texts.push(Array.from((this as HTMLElement).children, (child) => child.textContent!))
    }
    return original.call(this, deep)
  }
  t.after(() => {
    prototype.cloneNode = original
  })
  depot.add({ code: 'oak', mass: 2, ready: true })
  await flushMicrotasks()
  const second = { code: '<elm>', mass: 0, ready: false, [GEA_DIRTY]: 8 }
  depot.add(second, { code: 'ash', mass: null, ready: undefined })
  await flushMicrotasks()
  assert.equal(models.size, 1)
  // A boolean shows nothing, as `null` and `undefined` do. A number shows, 0 included.
  assert.deepEqual(texts, [
    ['oak', '2', '', 'send'],
    ['<elm>', '0', '', 'send'],
    ['ash', '', '', 'send'],
  ])
  assert.deepEqual(rack.labels(), ['oak', '<elm>', 'ash'])
  assert.deepEqual(rack.amounts(), ['2', '0', ''])
  assert.equal(rack.root.querySelector('elm'), null)
  const firstText = rack.root.querySelector('span')!.firstChild
  depot.first().mass = 18
  await flushMicrotasks()
  assert.deepEqual(rack.amounts(), ['18', '0', ''])
  assert.equal(rack.root.querySelector('span')!.firstChild, firstText)
  rack.app.dispose()
})

test('interleaved list views and text coercion cannot overwrite a partially filled row', async (t) => {
  const { depot, render } = await fixture(t)
  let nested: ReturnType<typeof render> | undefined
  let active = false
  depot.add(
    {
      code: 'oak',
      mass: {
        toString() {
          if (!active && !nested) {
            active = true
            nested = render()
            active = false
          }
          return active ? 'nested' : 'outer'
        },
      },
      ready: false,
    },
    { code: 'elm', mass: 100, ready: true },
  )
  await flushMicrotasks()
  const rack = render()
  assert.ok(nested)
  assert.deepEqual(rack.labels(), ['oak', 'elm'])
  assert.deepEqual(rack.amounts(), ['outer', '100'])
  assert.deepEqual(nested.amounts(), ['nested', '100'])
  rack.app.dispose()
  nested.app.dispose()
})

test('controls, mixed text, computed attrs and custom elements keep their normal row initialization', async () => {
  for (const content of [
    '<textarea>{pkg.mass}</textarea>',
    '<span>Total {pkg.mass}</span>',
    '<span title={format(pkg.code)}>{pkg.mass}</span>',
    '<parcel-info>{pkg.mass}</parcel-info>',
    '<span>{format(pkg.mass)}</span>',
  ]) {
    const view = ui.replace('<span>{pkg.mass}</span>', content)
    const code = await transformGeaSourceToEvalBody(view, '/Rack.tsx')
    assert.doesNotMatch(code, /const __model\s*=/, content)
  }
})

test('a filtered list clones plain content attributes and resets every field on insertion', async (t) => {
  const view = ui
    .replace('depot.parcels.map', 'depot.parcels.filter(pkg => pkg.ready).map')
    .replace(
      '<span>{pkg.mass}</span>',
      '<img src={pkg.icon} alt={pkg.code}/><span data-code={pkg.code}>{pkg.mass}</span>',
    )
  const output = await transformGeaSourceToEvalBody(view, '/Rack.tsx')
  assert.match(output, /const __model\s*=/)
  const rack = await indexedListFixture(t, '{pkg.mass}', undefined, view)
  const { depot } = rack
  depot.parcels = [
    { code: 'a', mass: 2, ready: true, icon: 'a.png' },
    { code: 'b', mass: 4, ready: false, icon: 'b.png' },
  ]
  await flushMicrotasks()
  assert.deepEqual(rack.labels(), ['a'])
  const first = rack.root.querySelector('img')
  depot.ready()
  await flushMicrotasks()
  assert.deepEqual(rack.labels(), ['a', 'b'])
  assert.equal(first, rack.root.querySelector('img'))
  assert.deepEqual(
    Array.from(rack.root.querySelectorAll('img'), (img) => [img.getAttribute('src'), img.getAttribute('alt')]),
    [
      ['a.png', 'a'],
      ['b.png', 'b'],
    ],
  )
  assert.deepEqual(
    Array.from(rack.root.querySelectorAll('span'), (span) => span.getAttribute('data-code')),
    ['a', 'b'],
  )
  depot.parcels = [{ ...depot.first(), icon: 'changed.png' }, depot.parcels[1]]
  await flushMicrotasks()
  assert.equal(first!.getAttribute('src'), 'changed.png')
})

test('row actions stay on the original buttons after a sibling is inserted', async (t) => {
  const { depot, render } = await fixture(t)
  depot.add(...parcels())
  const rack = render()
  const row = rack.root.querySelector('li')!
  const extra = document.createElement('button')
  row.prepend(extra)
  extra.click()
  assert.equal(depot.selected, '')
  row.querySelector('button:nth-child(2)')!.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  assert.equal(depot.selected, 'a')
  row.querySelector('b')!.click()
  await flushMicrotasks()
  assert.deepEqual(rack.labels().filter(Boolean), ['b', 'c', 'd', 'e'])
  rack.app.dispose()
})

test('delegated actions stay in the originating row when two views share a path', async (t) => {
  const { depot, render } = await fixture(t)
  depot.add(...parcels())
  const outer = render()
  const inner = render()
  outer.root.querySelector('li')!.appendChild(inner.root)
  inner.root.querySelectorAll<HTMLButtonElement>('li > button:first-child')[2].click()
  assert.equal(depot.selected, 'c')
  inner.app.dispose()
  outer.app.dispose()
})

test('delegated row clicks preserve user bindings, nested targets, cancellation and parent handlers', async (t) => {
  const view = ui
    .replace('<ol>', '<ol click={() => depot.pick("parent")}>')
    .replace(
      '() => depot.pick(pkg.code)}>{pkg.code}',
      '(__target) => {const __row = pkg.code; const __event=__target.type; __target.stopPropagation();__target.preventDefault();depot.pick(__row + __event)}}><i>{pkg.code}</i>',
    )
  const { depot, render } = await fixture(t, view)
  depot.add(...parcels())
  const rack = render()
  const row = rack.root.querySelector('li')!
  const target = row.querySelector('i')!
  const click = new window.MouseEvent('click', { bubbles: true, cancelable: true })
  assert.equal(target.dispatchEvent(click), false)
  assert.equal(depot.selected, 'aclick')
  row.querySelector('span')!.click()
  assert.equal(depot.selected, 'parent')
  rack.app.dispose()
})

test('nested click targets, currentTarget, mixed events and authored markers keep their original wiring', async (t) => {
  const view = ui
    .replace('<li key={pkg.code}>', '<li key={pkg.code} click={() => depot.pick("parent")}>')
    .replace('() => depot.pick(pkg.code)', '(e) => {e.stopPropagation(); depot.pick(pkg.code+e.currentTarget.tagName)}')
  const { depot, render } = await fixture(t, view)
  depot.add(...parcels())
  const rack = render()
  const row = rack.root.querySelector('li')!
  row.querySelector('button')!.click()
  assert.equal(depot.selected, 'aBUTTON')
  row.querySelector('span')!.click()
  assert.equal(depot.selected, 'parent')
  rack.app.dispose()
  for (const alternate of [
    ui.replace('<button click=', '<button data-gea-click="user" click='),
    ui.replace('<li key=', '<li click={() => depot.pick(pkg.code)} key='),
    ui.replace('<button click=', '<button mouseover={() => depot.pick(pkg.code)} click='),
    ui.replace('() => depot.pick(pkg.code)', '(event) => depot.pick(event.currentTarget.id + pkg.code)'),
  ]) {
    const code = await transformGeaSourceToEvalBody(alternate, '/Rack.tsx')
    assert.doesNotMatch(code, /\broot\d*\.__gc = __click_/)
  }
})

test('a row template local cannot hide a store used by a click handler', async (t) => {
  const view = ui
    .replace('export default class', 'const __model = depot\nexport default class')
    .replace('depot.pick(pkg.code)', '__model.pick("picked")')
  const { depot, render } = await fixture(t, view)
  depot.add(...parcels())
  const rack = render()
  t.after(() => rack.app.dispose())
  rack.root.querySelector('button')!.click()
  assert.equal(depot.selected, 'picked')
})

test('a row dispatcher does not shadow a store or import a conflicting helper', async () => {
  for (const binding of ['__click_L0', 'rowClickHandler']) {
    const view = ui.replaceAll('depot', binding)
    const code = await transformGeaSourceToEvalBody(view, '/Rack.tsx')
    assert.ok(code.includes(binding + '.pick('))
    assert.ok(!code.includes('const ' + binding + ' ='))
  }
})
