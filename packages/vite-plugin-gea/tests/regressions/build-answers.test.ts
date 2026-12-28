import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, it, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { build } from 'vite'
import { geaPlugin } from '../../src/index.ts'

// The runtime, and a list store the compiler writes out, ask the build what
// else it carries: see `BUILD_FLAGS` in the plugin. A build drops what stands
// behind a no. Each page here is built as an application is, and then used:
// what the build left out was not needed, and what the page needs is there.

const ASKED = /__GEA_(?!PAGE__)[A-Z_]+__/
const packagesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

// The modules of a build are files, as an application's are: the compiler
// reads a store module from where a component imports it.
async function bundle(
  t: TestContext,
  modules: Record<string, string>,
  // `outside`: a library, which leaves the runtime to the application that uses it.
  how: { outside?: boolean; runtime?: 'all' } = {},
): Promise<string> {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'gea-build-answers-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [name, text] of Object.entries(modules)) writeFileSync(path.join(root, name), text)
  const out = await build({
    configFile: false,
    logLevel: 'silent',
    root,
    publicDir: false,
    plugins: [geaPlugin({ runtime: how.runtime })],
    resolve: { alias: [{ find: '@geajs/core', replacement: path.join(packagesDir, 'gea/src') }] },
    build: {
      write: false,
      minify: false,
      lib: {
        entry: path.join(root, 'main.tsx'),
        formats: [how.outside ? 'es' : 'iife'],
        name: 'main',
        fileName: () => 'main.js',
      },
      rollupOptions: how.outside ? { external: [/^@geajs\/core/] } : {},
    },
  })
  const chunk = (Array.isArray(out) ? out[0] : (out as { output: unknown[] })).output.find(
    (c: { fileName: string }) => c.fileName === 'main.js',
  ) as { code: string }
  // A build that knows all it carries answers every name.
  assert.equal(ASKED.test(chunk.code), !!(how.outside || how.runtime), 'the names that are left')
  return chunk.code
}

/** Run the bundle `code` on a page of its own. What it put on `globalThis` under `names` is returned. */
function run<T extends string>(t: TestContext, code: string, names: T[]): Record<T, any> & { root: Element } {
  const { window } = new JSDOM('<main></main>')
  const globals: Record<string, unknown> = {
    window,
    document: window.document,
    Node: window.Node,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
  }
  for (const name of names) globals[name] = undefined
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original)
      else Reflect.deleteProperty(globalThis, name)
    })
  }
  t.after(() => window.close())
  new Function(code)()
  const made = { root: window.document.querySelector('main')! } as Record<T, any> & { root: Element }
  for (const name of names) (made as Record<string, unknown>)[name] = (globalThis as Record<string, unknown>)[name]
  return made
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const texts = (root: Element, selector: string) => [...root.querySelectorAll(selector)].map((el) => el.textContent)
const carries = (code: string, module: string) => code.includes(`runtime/${module}.ts`)

// A store module the compiler writes out as a list store.
const listStore = (name: string) => `import { Store } from '@geajs/core'
type Product = { sku: string; title: string }
class ${name} extends Store {
  active = ''
  products: Product[] = []
  choose(sku: string) { this.active = sku }
  discard(pos: number) { this.products.splice(pos, 1) }
  shout() { for (const p of this.products) p.title += '!' }
  swap() { const d = this.products; const a = d[0]; d[0] = d[1]; d[1] = a }
}
export default new ${name}()
`

// The class of a row is written the way the compiler takes for a list of a
// list store: one comparison of the row's key, and one class name.
const rows = (store: string, tag: string) =>
  `<${tag}>{${store}.products.map(product =>
      <li key={product.sku} class={${store}.active === product.sku ? 'current' : ''}>{product.title}</li>
    )}</${tag}>`

describe('a list store in a build', () => {
  it('works alone, on a page with nothing else of the store runtime', async (t) => {
    const code = await bundle(t, {
      'catalog.ts': listStore('Catalog'),
      'main.tsx': `import { Component } from '@geajs/core'
import catalog from './catalog'
class Inventory extends Component {
  template() { return ${rows('catalog', 'ul')} }
}
globalThis.catalog = catalog
globalThis.show = () => new Inventory().render(document.querySelector('main'))
`,
    })
    assert.match(code, /\b__commitRows\b/, 'the store module is written out as a list store')
    assert.equal(carries(code, 'slots'), false)
    // Nobody hears what the store writes: it does not say it.
    assert.equal(/\b__tell\(/.test(code), false)
    const { catalog, show, root } = run(t, code, ['catalog', 'show'])
    show()
    assert.deepEqual(texts(root, 'li'), [])
    const b = { sku: 'b', title: 'B' }
    catalog.products.push({ sku: 'a', title: 'A' }, b)
    await settle()
    assert.deepEqual(texts(root, 'li'), ['A', 'B'])
    catalog.products[0].title = 'A2'
    catalog.choose('b')
    await settle()
    assert.deepEqual(texts(root, 'li'), ['A2', 'B'])
    assert.deepEqual(texts(root, 'li.current'), ['B'])
    catalog.swap()
    await settle()
    assert.deepEqual(texts(root, 'li'), ['B', 'A2'])
    catalog.shout()
    await settle()
    assert.deepEqual(texts(root, 'li'), ['B!', 'A2!'])
    catalog.discard(0)
    await settle()
    assert.deepEqual(texts(root, 'li'), ['A2!'])
    assert.deepEqual(texts(root, 'li.current'), [])
    catalog.products = [{ sku: 'z', title: 'Z' }, catalog.products[0]]
    await settle()
    assert.deepEqual(texts(root, 'li'), ['Z', 'A2!'])
    catalog.flushSync()
    catalog.silent(() => catalog.choose('z'))
    await settle()
    assert.deepEqual(texts(root, 'li.current'), [])
    catalog.products.push({ sku: 'y', title: 'Y' })
    await settle()
    assert.deepEqual(texts(root, 'li'), ['Z', 'A2!', 'Y'])
  })

  it('and the rest of the store runtime tell each other of what they read and write', async (t) => {
    const code = await bundle(t, {
      'catalog.ts': listStore('Catalog'),
      'other.ts': `import { Store } from '@geajs/core'
class Other extends Store {
  picked: { sku: string; title: string } | null = null
}
export default new Other()
`,
      'main.tsx': `import { Component } from '@geajs/core'
import catalog from './catalog'
import other from './other'
class Inventory extends Component {
  template() {
    return <div><p>{catalog.products[0]?.title}</p><i>{catalog.products.length}</i><b>{catalog.active}</b><u>{other.picked?.title}:{catalog.products.indexOf(other.picked)}</u>${rows('catalog', 'ul')}</div>
  }
}
globalThis.catalog = catalog
globalThis.other = other
globalThis.show = () => new Inventory().render(document.querySelector('main'))
`,
    })
    assert.match(code, /\b__commitRows\b/, 'the store module is written out as a list store')
    assert.equal(carries(code, 'slots'), true)
    const { catalog, other, show, root } = run(t, code, ['catalog', 'other', 'show'])
    show()
    const page = () => [...texts(root, 'p, i, b, u'), ...texts(root, 'li')]
    assert.deepEqual(page(), ['', '0', '', ':-1'])
    const b = { sku: 'b', title: 'B' }
    catalog.products.push({ sku: 'a', title: 'A' }, b)
    await settle()
    assert.deepEqual(page(), ['A', '2', '', ':-1', 'A', 'B'])
    catalog.products[0].title = 'A2'
    catalog.choose('b')
    await settle()
    assert.deepEqual(page(), ['A2', '2', 'b', ':-1', 'A2', 'B'])
    // One value for the array and for each row, wherever it is read.
    assert.equal(catalog.products, catalog.products)
    assert.equal(catalog.products[1], catalog.products[1])
    assert.equal(catalog.products.indexOf(b), 1)
    // A second store takes the row as the object itself: both hear of a write through either.
    other.picked = b
    await settle()
    assert.equal(other.picked, catalog.products[1])
    assert.deepEqual(page(), ['A2', '2', 'b', 'B:1', 'A2', 'B'])
    other.picked.title = 'via other'
    await settle()
    assert.deepEqual(page(), ['A2', '2', 'b', 'via other:1', 'A2', 'via other'])
    catalog.shout()
    await settle()
    assert.deepEqual(page(), ['A2!', '2', 'b', 'via other!:1', 'A2!', 'via other!'])
    catalog.swap()
    await settle()
    assert.deepEqual(page(), ['via other!', '2', 'b', 'via other!:0', 'via other!', 'A2!'])
    catalog.discard(0)
    await settle()
    assert.deepEqual(page(), ['A2!', '1', 'b', 'via other!:-1', 'A2!'])
    catalog.products = []
    await settle()
    assert.deepEqual(page(), ['', '0', 'b', 'via other!:-1'])
  })

  const alone = {
    'catalog.ts': listStore('Catalog'),
    'main.tsx': `import { Component } from '@geajs/core'
import catalog from './catalog'
export class Inventory extends Component {
  template() { return ${rows('catalog', 'ul')} }
}
export { catalog }
`,
  }

  it('asks the page what it carries where the runtime is left outside the build', async (t) => {
    const code = await bundle(t, alone, { outside: true })
    assert.match(code, /\b__commitRows\b/, 'the store module is written out as a list store')
    assert.match(code, /from\s*["']@geajs\/core/)
    // The store says what it writes, to whatever the application has.
    assert.match(code, /typeof __GEA_TOLD__/)
    assert.match(code, /typeof __GEA_SLOTS__/)
    assert.match(code, /\b__tell\(/)
  })

  it('asks the page what it carries with `runtime: "all"`', async (t) => {
    const code = await bundle(t, alone, { runtime: 'all' })
    assert.match(code, /typeof __GEA_TOLD__/)
    assert.match(code, /\b__tell\(/)
    assert.equal(carries(code, 'slots'), true)
  })

  it('tells another list store of a row they both show', async (t) => {
    const code = await bundle(t, {
      'catalog.ts': listStore('Catalog'),
      'archive.ts': listStore('Archive'),
      'main.tsx': `import { Component } from '@geajs/core'
import catalog from './catalog'
import archive from './archive'
class Inventory extends Component {
  template() { return <div>${rows('catalog', 'ul')}${rows('archive', 'ol')}</div> }
}
globalThis.catalog = catalog
globalThis.archive = archive
globalThis.show = () => new Inventory().render(document.querySelector('main'))
`,
    })
    assert.equal(carries(code, 'slots'), false)
    const { catalog, archive, show, root } = run(t, code, ['catalog', 'archive', 'show'])
    show()
    const row = { sku: 'r', title: 'R' }
    catalog.products.push(row, { sku: 'a', title: 'A' })
    archive.products.push({ sku: 'o', title: 'O' }, row)
    await settle()
    assert.deepEqual(texts(root, 'ul li'), ['R', 'A'])
    assert.deepEqual(texts(root, 'ol li'), ['O', 'R'])
    catalog.products[0].title = 'X'
    await settle()
    assert.deepEqual(texts(root, 'ul li'), ['X', 'A'])
    assert.deepEqual(texts(root, 'ol li'), ['O', 'X'])
    archive.shout()
    await settle()
    assert.deepEqual(texts(root, 'ul li'), ['X!', 'A'])
    assert.deepEqual(texts(root, 'ol li'), ['O!', 'X!'])
  })
})

const nested = (hook: string) => `import { Component } from '@geajs/core'
class Child extends Component {
  ${hook.replaceAll('NAME', 'child')}
  template() { return <i>c</i> }
}
class View extends Component {
  ${hook.replaceAll('NAME', 'view')}
  template() { return <p><Child /></p> }
}
globalThis.seen = []
globalThis.show = () => new View().render(document.querySelector('main'))
`
const asksAfterRender = (code: string) => /\bfunction afterRender\(/.test(code)

describe('onAfterRender() in a build', () => {
  it('is left out of a build where no component has one', async (t) => {
    const code = await bundle(t, { 'main.tsx': nested('') })
    assert.equal(asksAfterRender(code), false)
    const { show, root } = run(t, code, ['seen', 'show'])
    show()
    assert.deepEqual(texts(root, 'i'), ['c'])
  })

  const hooks: [name: string, hook: string][] = [
    ['a method', `onAfterRender() { globalThis.seen.push('NAME:' + !!document.querySelector('main i')) }`],
    ['a field', `onAfterRender = () => { globalThis.seen.push('NAME:' + !!document.querySelector('main i')) }`],
    [
      'a method that takes what it is not given',
      `onAfterRender(when = Date.now()) { globalThis.seen.push('NAME:' + !!document.querySelector('main i')) }`,
    ],
  ]
  for (const [name, hook] of hooks) {
    it(`runs for ${name}, once the page has the components`, async (t) => {
      const code = await bundle(t, { 'main.tsx': nested(hook) })
      assert.equal(asksAfterRender(code), true)
      const { seen, show } = run(t, code, ['seen', 'show'])
      show()
      assert.deepEqual(seen, ['child:true', 'view:true'])
    })
  }

  it('runs for the components of the router', async (t) => {
    const code = await bundle(t, {
      'main.tsx': `import { Component } from '@geajs/core'
import { RouterView, Link } from '@geajs/core/router'
class Home extends Component {
  template() { return <section><Link to="/">home</Link></section> }
}
class View extends Component {
  template() { return <p><RouterView routes={{ '/': Home }} /></p> }
}
globalThis.show = () => new View().render(document.querySelector('main'))
`,
    })
    assert.equal(asksAfterRender(code), true)
  })
})
