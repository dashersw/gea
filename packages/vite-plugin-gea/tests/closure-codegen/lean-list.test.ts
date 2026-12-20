import assert from 'node:assert/strict'
import { it } from 'node:test'
import { JSDOM } from 'jsdom'
import { transformCompiledStoreModule } from '../../src/closure-codegen/transform/transform-store.ts'
import {
  buildEvalPrelude,
  compileJsxComponent,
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
    assert.match(result.code, /const __rowProxy/)
    assert.doesNotMatch(result.code, /__LIST_|__VALUE_|CompiledLeanStore/)
  }
  for (const source of [
    view,
    view.replaceAll('catalog', 'warehouse').replaceAll('products', 'records').replaceAll('sku', 'uuid'),
  ]) {
    const code = await transformGeaSourceToEvalBody(source, '/Inventory.tsx')
    assert.match(code, /const __kl_init/)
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
    assert.doesNotMatch(result.code, /const __rowProxy/)
  }
})

it('preserves arbitrary keys across replacement, updates, swaps, selection and removal', async (t) => {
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

async function loadCatalog() {
  const bindings = mergeEvalBindings({})
  const code = await transformGeaSourceToEvalBody(inventory, '/catalog.ts')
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
