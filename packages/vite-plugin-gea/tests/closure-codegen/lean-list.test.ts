import assert from 'node:assert/strict'
import { it } from 'node:test'
import { JSDOM } from 'jsdom'
import { Store } from '../../../gea/src/store'
import { transformCompiledStoreModule } from '../../src/closure-codegen/transform/transform-store.ts'
import { transformFile } from '../../src/closure-codegen/transform.ts'
import {
  buildEvalPrelude,
  compileJsxComponent,
  evalBodyOf,
  mergeEvalBindings,
  transformGeaSourceToEvalBody,
} from '../helpers/compile.ts'

const inventory = `
import { Store } from '@geajs/core'
type Product = { sku: string; title: string }
class Catalog extends Store {
  active = ''
  products: Product[] = []
  choose(sku: string) { this.active = sku }
  discard(pos: number) { this.products.splice(pos, 1) }
}
export default new Catalog()
`

const view = `
import { Component } from '@geajs/core'
import catalog from './catalog'
export default class Inventory extends Component {
  template() {
    return <ul>{catalog.products.map(product =>
      <li key={product.sku} class={catalog.active === product.sku ? 'current' : ''}>{product.title}</li>
    )}</ul>
  }
}
`

it('selects list specializations independently of names, method count and declaration order', async () => {
  for (const source of [
    inventory,
    inventory.replace('type Product =', 'interface Product'),
    inventory.replace('type Product', 'export type Product'),
    inventory
      .replace('Product[]', 'Array<{sku:string; title:string}>')
      .replace('choose(', 'focus(')
      .replace('  active', '  extra() {}\n  active'),
  ]) {
    const result = transformCompiledStoreModule(source)
    assert.equal(result?.ir?.runtimeBase, 'lean')
    assert.match(result.code, /\b__commitRows\b/)
    assert.doesNotMatch(result.code, /__LIST_|__VALUE_|CompiledLeanStore/)
  }
  for (const source of [
    view,
    view.replaceAll('catalog', 'warehouse').replaceAll('products', 'records').replaceAll('sku', 'uuid'),
  ]) {
    const code = await transformGeaSourceToEvalBody(source, '/Inventory.tsx')
    // The list by one field of the runtime shows it.
    assert.match(code, /\bfieldRows\(/)
    assert.doesNotMatch(code, /__kl_/)
    assert.doesNotMatch(code, /__KEY_FIELD__|__KEY_NAME__|row\.id\b/)
  }
})

it('keeps unsupported shapes and colliding bindings on the regular store path', () => {
  for (const source of [
    inventory.replace('title: string', 'details: { title: string }'),
    inventory.replace("active = ''", 'active = {id: 0}'),
    inventory.replace("active = ''", "active = ''\n  page = 1"),
    inventory.replace('Product[]', 'unknown[]'),
    inventory.replace('this.products.splice(pos, 1)', 'this.products.reverse()'),
    inventory.replace('this.products.splice(pos, 1)', 'this.products.length = 0'),
    inventory.replace('class Catalog', 'const __store = 1; class Catalog'),
    inventory.replace('  active =', '  get total() { return this.products.length }\n  active ='),
    inventory + '\nexport const another = new Catalog()',
  ]) {
    const result = transformCompiledStoreModule(source)
    assert.ok(result?.changed)
    assert.doesNotMatch(result.code, /\b__commitRows\b/)
  }
})

// A view is compiled in one of two ways. Where the compiler knows that the
// module the view imports is written out as a list store, the list is the
// store's own (`storeRows`). Where it does not, the list finds that out when
// the page runs (`fieldRows`).
type CompileView = (source: string, id: string, name: string, bindings: Record<string, unknown>) => Promise<any>
const WAYS: Record<string, CompileView> = {
  'the list finds the list store when the page runs': compileJsxComponent,
  'the compiler knows the store is a list store': async (source, id, name, bindings) => {
    const { code } = transformFile(source, id, { listStoreField: () => 'products' })
    assert.match(code, /\bstoreRows\(/)
    const all = mergeEvalBindings(bindings)
    const body = buildEvalPrelude() + (await evalBodyOf(code)) + `\nreturn ${name};`
    return new Function(...Object.keys(all), body)(...Object.values(all))
  },
}

for (const [way, compileView] of Object.entries(WAYS)) {
  it(`preserves arbitrary keys across replacement, updates, swaps, selection and removal: ${way}`, async (t) => {
    const dom = new JSDOM('<main></main>')
    const { window } = dom
    const globals = {
      window,
      document: window.document,
      Node: window.Node,
      Element: window.Element,
      HTMLElement: window.HTMLElement,
    }
    for (const [name, value] of Object.entries(globals)) {
      const original = Object.getOwnPropertyDescriptor(globalThis, name)
      Object.defineProperty(globalThis, name, { value, configurable: true })
      t.after(() => {
        if (original) Object.defineProperty(globalThis, name, original)
        else Reflect.deleteProperty(globalThis, name)
      })
    }
    t.after(() => window.close())
    const catalog = await loadCatalog()
    const Inventory = await compileView(view, '/Inventory.tsx', 'Inventory', { catalog })
    const app = new Inventory()
    const root = document.querySelector('main')!
    app.render(root)
    const rows = root.querySelector('ul')!.children
    const product = (sku: string, title = sku) => ({ sku, title })
    catalog.products.push(product('a'), product('b'), product('c'))
    await Promise.resolve()
    const [a, b, c] = Array.from(rows)
    assert.equal(rows.length, 3)
    catalog.choose('b')
    assert.equal(b.className, 'current')
    catalog.products = [product('c', 'C'), product('b', 'B'), product('d')]
    await Promise.resolve()
    assert.equal(rows[0], c)
    assert.equal(rows[1], b)
    assert.equal(a.isConnected, false)
    assert.equal(root.textContent, 'CBd')
    catalog.choose('c')
    assert.equal(c.className, 'current')
    assert.equal(b.className, '')
    const items = catalog.products
    ;[items[0], items[1]] = [items[1], items[0]]
    await Promise.resolve()
    assert.equal(rows[1], c)
    items[1].title = 'edited'
    await Promise.resolve()
    assert.equal(c.textContent, 'edited')
    items[0] = product('b', 'first')
    items[0] = product('b', 'last')
    await Promise.resolve()
    assert.equal(rows[0], b)
    assert.equal(b.textContent, 'last')
    catalog.discard(-1)
    await Promise.resolve()
    assert.equal(rows.length, 2)
    assert.equal(rows[0], b)
    catalog.discard(0)
    await Promise.resolve()
    assert.equal(rows[0], c)
    catalog.products = []
    await Promise.resolve()
    assert.equal(rows.length, 0)
    app.dispose()
  })

  // The component is told after every update of the list, also one the store
  // hands its one list as it is: the row that went out, the field that was
  // written.
  it(`calls onItemSync after every update of the list of a list store: ${way}`, async (t) => {
    const dom = new JSDOM('<main></main>')
    const { window } = dom
    const globals = {
      window,
      document: window.document,
      Node: window.Node,
      Element: window.Element,
      HTMLElement: window.HTMLElement,
    }
    for (const [name, value] of Object.entries(globals)) {
      const original = Object.getOwnPropertyDescriptor(globalThis, name)
      Object.defineProperty(globalThis, name, { value, configurable: true })
      t.after(() => {
        if (original) Object.defineProperty(globalThis, name, original)
        else Reflect.deleteProperty(globalThis, name)
      })
    }
    t.after(() => window.close())
    const told: string[] = []
    const catalog = await loadCatalog(
      inventory.replace(
        '  discard(',
        '  rename(pos: number, title: string) { this.products[pos].title = title }\n  discard(',
      ),
    )
    const Inventory = await compileView(
      view.replace(
        '  template() {',
        "  onItemSync(id, index) { told.push(id + ' ' + index + ' ' + this.el.textContent) }\n  template() {",
      ),
      '/Inventory.tsx',
      'Inventory',
      { catalog, told },
    )
    const app = new Inventory()
    app.render(document.querySelector('main')!)
    const step = async (act: () => void, shown: string, label: string) => {
      told.length = 0
      act()
      await Promise.resolve()
      await Promise.resolve()
      assert.deepEqual(told, ['L0 0 ' + shown], label)
    }
    const product = (sku: string) => ({ sku, title: sku })
    await step(() => catalog.products.push(product('a'), product('b'), product('c')), 'abc', 'rows are added')
    await step(() => catalog.rename(1, 'B'), 'aBc', 'a method writes a field of a row')
    await step(() => catalog.discard(0), 'Bc', 'a method takes a row out')
    await step(() => (catalog.products = [product('x')]), 'x', 'the array is replaced')
    app.dispose()
  })
}

async function loadCatalog(source = inventory) {
  const bindings = mergeEvalBindings({})
  const code = await transformGeaSourceToEvalBody(source, '/catalog.ts')
  return new Function(...Object.keys(bindings), buildEvalPrelude() + code.replace('export default ', 'return '))(
    ...Object.values(bindings),
  )
}

it('batches path and root notifications and respects unsubscribe', async () => {
  const catalog = await loadCatalog()
  const labels: string[] = []
  const batches: number[] = []
  const off = catalog.observe(['products', '0', 'title'], (title: string) => labels.push(title))
  catalog.observe([], (value: unknown, changes: unknown[]) => {
    assert.equal(value, catalog)
    batches.push(changes.length)
  })
  catalog.products.push({ sku: 'fruit', title: 'Pear' })
  catalog.products[0].title = 'Plum'
  catalog.choose('fruit')
  await Promise.resolve()
  assert.deepEqual(labels, ['Plum'])
  assert.deepEqual(batches, [3])
  off()
  catalog.products[0].title = 'Kiwi'
  await Promise.resolve()
  assert.deepEqual(labels, ['Plum'])
  assert.deepEqual(batches, [3, 1])
})

const sharing = `
import { Store } from '@geajs/core'
type Product = { sku: string; title: string }
class Catalog extends Store {
  active = ''
  products: Product[] = []
  choose(sku: string) { this.active = sku }
  discard(pos: number) { this.products.splice(pos, 1) }
  shout() { for (const p of this.products) p.title += '!' }
  swap() { const d = this.products; const a = d[0]; d[0] = d[1]; d[1] = a }
}
export default new Catalog()
`

const sharingView = `
import { Component } from '@geajs/core'
import catalog from './catalog'
export default class Inventory extends Component {
  template() {
    return <div><p>{catalog.products[0]?.title}</p><i>{catalog.products.length}</i><b>{catalog.active}</b><u>{other.picked?.title}:{catalog.products.indexOf(other.picked)}</u><ul>{catalog.products.map(product =>
      <li key={product.sku} class={catalog.active === product.sku ? 'current' : ''}>{product.title}</li>
    )}</ul></div>
  }
}
`

it('hands out one value for a row, and tells every holder of it', async (t) => {
  const dom = new JSDOM('<main></main>')
  const { window } = dom
  const globals = {
    window,
    document: window.document,
    Node: window.Node,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
  }
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original)
      else Reflect.deleteProperty(globalThis, name)
    })
  }
  t.after(() => window.close())
  const bindings = mergeEvalBindings({})
  const code = await transformGeaSourceToEvalBody(sharing, '/catalog.ts')
  assert.match(code, /\b__commitRows\b/, 'the store module is written out as a list store')
  const catalog = new Function(
    ...Object.keys(bindings),
    buildEvalPrelude() + code.replace('export default ', 'return '),
  )(...Object.values(bindings))
  class Other extends Store {
    picked: { sku: string; title: string } | null = null
  }
  const other = new Other() as { picked: { sku: string; title: string } | null }
  const Inventory = await compileJsxComponent(sharingView, '/Inventory.tsx', 'Inventory', { catalog, other })
  const app = new Inventory()
  const root = document.querySelector('main')!
  app.render(root)
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
  const page = (first: string, count: number, active: string, picked: string, rows: string[]) =>
    `<div><p>${first}</p><i>${count}</i><b>${active}</b><u>${picked}</u><ul>${rows.join('')}</ul></div>`
  // A row that is not the chosen one has no class attribute.
  const li = (title: string, current = false) => `<li${current ? ' class="current"' : ''}>${title}</li>`
  assert.equal(root.innerHTML, page('', 0, '', ':-1', []))

  // Text outside the list follows the fields of the store.
  const b = { sku: 'b', title: 'B' }
  catalog.products.push({ sku: 'a', title: 'A' }, b)
  await settle()
  assert.equal(root.innerHTML, page('A', 2, '', ':-1', [li('A'), li('B')]))
  catalog.products[0].title = 'A2'
  catalog.choose('b')
  await settle()
  assert.equal(root.innerHTML, page('A2', 2, 'b', ':-1', [li('A2'), li('B', true)]))

  // One value for the array and for each row, wherever it is read.
  assert.equal(catalog.products, catalog.products)
  assert.equal(catalog.products[1], catalog.products[1])
  assert.equal(catalog.products.indexOf(catalog.products[1]), 1)
  assert.equal(catalog.products.indexOf(b), 1, 'the object the application made is found too')

  // A second store takes the row as the object itself: both hear of a write through either.
  other.picked = b
  await settle()
  assert.equal(other.picked, catalog.products[1])
  assert.equal(root.innerHTML, page('A2', 2, 'b', 'B:1', [li('A2'), li('B', true)]))
  other.picked!.title = 'via other'
  await settle()
  assert.equal(root.innerHTML, page('A2', 2, 'b', 'via other:1', [li('A2'), li('via other', true)]))
  catalog.shout()
  await settle()
  assert.equal(root.innerHTML, page('A2!', 2, 'b', 'via other!:1', [li('A2!'), li('via other!', true)]))
  catalog.swap()
  await settle()
  assert.equal(root.innerHTML, page('via other!', 2, 'b', 'via other!:0', [li('via other!', true), li('A2!')]))
  catalog.discard(0)
  await settle()
  assert.equal(root.innerHTML, page('A2!', 1, 'b', 'via other!:-1', [li('A2!')]))
  // The list gave the row up: it hears no more of it, the second store does.
  other.picked!.title = 'gone'
  await settle()
  assert.equal(root.innerHTML, page('A2!', 1, 'b', 'gone:-1', [li('A2!')]))
})

it('gives a handler of the application the records that are for it', async () => {
  const catalog = await loadCatalog()
  const seen: any[][] = []
  catalog.observe('products', (_value: unknown, changes: any[]) => seen.push(changes))
  catalog.products = [{ sku: 'a', title: 'A', more: { deep: 1 } } as any]
  await Promise.resolve()
  seen.length = 0
  catalog.products[0].more.deep = 2
  await Promise.resolve()
  assert.equal(seen.length, 1)
  assert.ok(
    seen[0].every((change) => !change.above),
    'no record for the row above a write',
  )
  seen.length = 0
  delete catalog.products[0].title
  await Promise.resolve()
  assert.equal(seen.length, 1)
  assert.deepEqual(
    seen[0].map((change) => [change.type, change.row, change.previousValue]),
    [['delete', undefined, 'A']],
  )
})

it('shows the array as it stands after several writes in one turn, and after silent writes', async (t) => {
  const dom = new JSDOM('<main></main>')
  const { window } = dom
  const globals = {
    window,
    document: window.document,
    Node: window.Node,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
  }
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original)
      else Reflect.deleteProperty(globalThis, name)
    })
  }
  t.after(() => window.close())
  const catalog = await loadCatalog()
  const Inventory = await compileJsxComponent(view, '/Inventory.tsx', 'Inventory', { catalog })
  const app = new Inventory()
  const root = document.querySelector('main')!
  app.render(root)
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
  const product = (sku: string, title = sku) => ({ sku, title })
  const text = () =>
    Array.from(root.querySelectorAll('li'))
      .map((li) => li.textContent)
      .join()
  const reset = async () => {
    catalog.products = [product('a'), product('b'), product('c'), product('d')]
    await settle()
    assert.equal(text(), 'a,b,c,d')
  }

  await reset()
  catalog.discard(0)
  catalog.discard(1)
  await settle()
  assert.equal(text(), 'b,d', 'two rows out, each counted from the array as it then is')

  await reset()
  {
    const items = catalog.products
    const held = items.shift()
    held.title = 'X'
    items.push(held)
  }
  await settle()
  assert.equal(text(), 'b,c,d,X', 'a row out, written to, and in again')

  await reset()
  {
    const items = catalog.products
    const held = items[0]
    items[0] = items[1]
    held.title = 'X'
    items[1] = held
  }
  await settle()
  assert.equal(text(), 'b,X,c,d', 'two rows change places, one written to while out')

  await reset()
  {
    const gone = catalog.products[1]
    catalog.discard(1)
    gone.sku = 'z'
  }
  await settle()
  assert.equal(text(), 'a,c,d', 'a row out, then its key changes')

  await reset()
  catalog.silent(() => {
    catalog.products.push(product('e'))
  })
  await settle()
  assert.equal(text(), 'a,b,c,d', 'a silent write shows nothing')
  catalog.products[4].title = 'E'
  await settle()
  assert.equal(text(), 'a,b,c,d,E', 'a write to the row that came silently shows it')
  catalog.products[0].title = 'A'
  catalog.flushSync()
  assert.equal(text(), 'A,b,c,d,E', 'flushSync brings the page up to date at once')

  // Two rows with one key: the same object twice, or two objects with one sku.
  await reset()
  catalog.products.push(catalog.products[0])
  await settle()
  assert.equal(text(), 'a,b,c,d,a', 'the same object twice')
  catalog.products[0].title = 'A'
  await settle()
  assert.equal(text(), 'A,b,c,d,A', 'a write to it shows in both rows')
  catalog.products.push(product('e'))
  await settle()
  assert.equal(text(), 'A,b,c,d,A,e')
  catalog.discard(0)
  await settle()
  assert.equal(text(), 'b,c,d,A,e', 'one of the two goes, and each key has one row again')
  catalog.products[3].title = 'a'
  catalog.discard(0)
  await settle()
  assert.equal(text(), 'c,d,a,e')
  catalog.products = [product('x'), product('x', 'y'), product('z')]
  await settle()
  assert.equal(text(), 'x,y,z', 'two objects with one sku')
  catalog.products[1].title = 'Y'
  await settle()
  assert.equal(text(), 'x,Y,z')
  catalog.products.reverse()
  await settle()
  assert.equal(text(), 'z,Y,x')
  catalog.products.splice(1, 1)
  catalog.products.push(product('w'))
  await settle()
  assert.equal(text(), 'z,x,w')
  catalog.products[0].title = 'Z'
  await settle()
  assert.equal(text(), 'Z,x,w')
  app.dispose()
})

// With a list store on the page, what is told while a browser event is
// dispatched is run at the end of that event, and not in a microtask after
// it: whichever way the write went, through a method of the store or through
// what the store handed out, and whatever was written, another store and
// the component too.

const stock = `
import { Store } from '@geajs/core'
type Item = { id: number; name: string }
class Stock extends Store {
  current = 0
  items: Item[] = []
  fill() { this.items = [{ id: 1, name: 'a' }, { id: 2, name: 'b' }, { id: 3, name: 'c' }] }
  add(id: number) { this.items.push({ id, name: 'n' + id }) }
  rename(id: number, name: string) { const item = this.items.find((i) => i.id === id); if (item) item.name = name }
  turn() { const all = this.items; const first = all[0]; all[0] = all[all.length - 1]; all[all.length - 1] = first }
  pick(id: number) { this.current = id }
}
export default new Stock()
`

const stockView = `
import { Component } from '@geajs/core'
import stock from './stock'
import notes from './notes'
export default class Shelf extends Component {
  count = 0
  template() {
    return <div>
      <b>{stock.current}</b><i>{stock.items.length}</i><em>{notes.text}</em><s>{this.count}</s>
      <ul>{stock.items.map(item =>
        <li key={item.id} class={stock.current === item.id ? 'current' : ''} click={() => stock.pick(item.id)} dblclick={() => { item.name += '!' }}>{item.name}</li>
      )}</ul>
      <button id="add" click={() => stock.add(4)}>add</button>
      <button id="rename" click={() => stock.rename(2, 'B')}>rename</button>
      <button id="turn" click={() => stock.turn()}>turn</button>
      <button id="outside-row" click={() => { stock.items[0].name = 'first' }}>row</button>
      <button id="outside-find" click={() => { stock.items.find((i) => i.id === 2)!.name = 'found' }}>find</button>
      <button id="outside-place" click={() => { stock.items[1] = { id: 9, name: 'nine' } }}>place</button>
      <button id="outside-push" click={() => { stock.items.push({ id: 5, name: 'pushed' }) }}>push</button>
      <button id="outside-order" click={() => { stock.items.reverse() }}>order</button>
      <button id="several" click={() => { stock.add(6); stock.rename(6, 'six'); stock.pick(6) }}>several</button>
      <button id="nested" click={() => { stock.pick(1); (document.getElementById('add') as any).click(); stock.rename(1, 'one') }}>nested</button>
      <button id="note" click={() => { notes.text += 'n' }}>note</button>
      <button id="count" click={() => { this.count++ }}>count</button>
      <button id="both" click={() => { notes.text += 'm'; stock.add(8) }}>both</button>
    </div>
  }
}
`

it('runs what was told at the end of the event that wrote, with a list store on the page', async (t) => {
  const dom = new JSDOM('<main></main>')
  const { window } = dom
  const globals = {
    window,
    document: window.document,
    Node: window.Node,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
  }
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original)
      else Reflect.deleteProperty(globalThis, name)
    })
  }
  t.after(() => window.close())
  // The listeners the runtime puts on the document, by the type they hear.
  const heard = new Map<string, (event: object) => void>()
  const page = document
  const listen = page.addEventListener
  page.addEventListener = ((type: string, listener: (event: object) => void, options?: boolean) => {
    heard.set(type, listener)
    listen.call(page, type, listener as EventListener, options)
  }) as typeof listen
  t.after(() => {
    page.addEventListener = listen
  })

  const bindings = mergeEvalBindings({})
  const code = await transformGeaSourceToEvalBody(stock, '/stock.ts')
  assert.match(code, /listStores/, 'the store of this test is a list store')
  const store = new Function(...Object.keys(bindings), buildEvalPrelude() + code.replace('export default ', 'return '))(
    ...Object.values(bindings),
  )
  class Notes extends Store {
    text = ''
  }
  const notes = new Notes() as Store & { text: string }
  const Shelf = await compileJsxComponent(stockView, '/Shelf.tsx', 'Shelf', { stock: store, notes })
  const app = new Shelf()
  const root = document.querySelector('main')!
  app.render(root)
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
  const text = (tag: string) => root.querySelector(tag)!.textContent
  const shown = () =>
    `${text('b')}/${text('i')}/${text('em')}/${text('s')} ` +
    Array.from(root.querySelectorAll('li'))
      .map((li) => li.textContent + (li.className ? '*' : ''))
      .join()
  // An event as the browser sends one for the user, or as a script sends one.
  const send = (type: string, target: Element, isTrusted = true): void => {
    const path: Node[] = []
    for (let n: Node | null = target; n; n = n.parentNode) path.push(n)
    heard.get(type)!({ target, isTrusted, cancelBubble: false, composedPath: () => path })
  }
  const press = (id: string, isTrusted = true): void => send('click', root.querySelector('#' + id)!, isTrusted)
  const row = (index: number): Element => root.querySelectorAll('li')[index]

  store.fill()
  await settle()
  assert.equal(shown(), '0/3//0 a,b,c')

  press('add')
  assert.equal(shown(), '0/4//0 a,b,c,n4', 'a method that adds a row')
  press('rename')
  assert.equal(shown(), '0/4//0 a,B,c,n4', 'a method that finds a row and writes to it')
  press('turn')
  assert.equal(shown(), '0/4//0 n4,B,c,a', 'a method that writes two places')
  send('click', row(2))
  assert.equal(shown(), '3/4//0 n4,B,c*,a', 'a row that is clicked')
  send('dblclick', row(3))
  assert.equal(shown(), '3/4//0 n4,B,c*,a!', 'a row written to by its own handler')
  press('outside-row')
  assert.equal(shown(), '3/4//0 first,B,c*,a!', 'a row written to through what the store handed out')
  press('outside-find')
  assert.equal(shown(), '3/4//0 first,found,c*,a!', 'a row that a method of the array gave')
  press('outside-place')
  assert.equal(shown(), '3/4//0 first,nine,c*,a!', 'a place written to through what the store handed out')
  press('outside-push')
  assert.equal(shown(), '3/5//0 first,nine,c*,a!,pushed', 'a row added through what the store handed out')
  press('outside-order')
  assert.equal(shown(), '3/5//0 pushed,a!,c*,nine,first', 'an order changed through what the store handed out')
  press('several')
  assert.equal(shown(), '6/6//0 pushed,a!,c,nine,first,six*', 'several writes in one event')
  press('note')
  assert.equal(shown(), '6/6/n/0 pushed,a!,c,nine,first,six*', 'another store that is written to')
  press('count')
  assert.equal(shown(), '6/6/n/1 pushed,a!,c,nine,first,six*', 'the component that is written to')

  store.fill()
  await settle()
  press('nested')
  assert.equal(shown(), '1/4/n/1 one*,b,c,n4', 'an event sent by a handler is run with the event around it')

  // An event that a script sent can return to code that writes on: what was
  // told is run in a microtask, as outside of events.
  press('rename', false)
  assert.equal(shown(), '1/4/n/1 one*,b,c,n4')
  await settle()
  assert.equal(shown(), '1/4/n/1 one*,B,c,n4')

  // Where a handler of the application waits to be called, the microtask
  // stands: the handlers are called first, and not inside the event.
  const seen: string[] = []
  const off = store.observe('current', (value: unknown) => seen.push(`${value} with ${shown()}`))
  send('click', row(1))
  assert.deepEqual(seen, [])
  // The class of the chosen row follows the write itself; the rest waits.
  assert.equal(shown(), '1/4/n/1 one,B*,c,n4')
  await settle()
  assert.deepEqual(seen, ['2 with 1/4/n/1 one,B*,c,n4'])
  assert.equal(shown(), '2/4/n/1 one,B*,c,n4')
  // Nothing waits for a handler when another field is written.
  press('add')
  assert.equal(shown(), '2/5/n/1 one,B*,c,n4,n4')
  off()
  send('click', row(0))
  assert.equal(shown(), '1/5/n/1 one*,B,c,n4,n4', 'at the end of the event again when nothing observes')

  // The same for a handler on another store.
  seen.length = 0
  const offNotes = notes.observe('text', (value: unknown) => seen.push(`${value} with ${shown()}`))
  press('both')
  assert.deepEqual(seen, [])
  assert.equal(shown(), '1/5/n/1 one*,B,c,n4,n4')
  await settle()
  assert.deepEqual(seen, ['nm with 1/5/n/1 one*,B,c,n4,n4'])
  assert.equal(shown(), '1/6/nm/1 one*,B,c,n4,n4,n8')
  offNotes()
  press('note')
  assert.equal(shown(), '1/6/nmn/1 one*,B,c,n4,n4,n8')
  app.dispose()
})
