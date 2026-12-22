import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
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
  const created: object[] = []
  const counted = new Proxy(Proxy, {
    construct(target, args) {
      created.push(args[0])
      return Reflect.construct(target, args)
    },
  })
  const depot = new Function(
    ...Object.keys(bindings),
    'Proxy',
    '"use strict";\n' + buildEvalPrelude() + code.replace('export default __store', 'return __store'),
  )(...Object.values(bindings), counted)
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
  return { depot, render, created }
}

test('direct updates, indexed assignments, appends and removal avoid proxy construction until an item escapes', async (t) => {
  const { depot, render, created } = await fixture(t)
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
  assert.deepEqual(created, [])
  const row = depot.first()
  row.mass = 31
  await flushMicrotasks()
  assert.deepEqual(rack.amounts(), ['31', '10'])
  assert.equal(created.length, 2)
  rack.app.dispose()
})

test('a late observer receives complete update and removal records in mutation order', async (t) => {
  const { depot, render } = await fixture(t)
  depot.parcels = parcels()
  const rack = render()
  const log: any[][] = []
  depot.weigh()
  depot.observe('', (_: unknown, changes: any[]) => log.push(changes))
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

test('disposing a view with an edit pending preserves the record for a late observer', async (t) => {
  const { depot, render } = await fixture(t)
  depot.parcels = parcels()
  const rack = render()
  depot.dispatch(0)
  rack.app.dispose()
  const log: any[] = []
  depot.observe('parcels', (_: unknown, changes: any[]) => log.push(...changes))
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
  const { depot, render, created } = await fixture(t)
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
  assert.deepEqual(created, [])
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
  const { depot, created } = await fixture(t)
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
  assert.deepEqual(created, [])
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

async function indexedListFixture(t: TestContext, expression: string, derived?: string) {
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
  const template = ui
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
