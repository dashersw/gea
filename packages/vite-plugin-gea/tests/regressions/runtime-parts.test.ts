import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, it, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { build, type Plugin } from 'vite'
import { geaPlugin, type GeaPluginOptions } from '../../src/index.ts'

// Some parts of the runtime are taken by a build only where a module of the
// build names what the part is for: `store.observe(path, handler)`, a Map,
// Set or Date in a store, an object in a store that is frozen,
// `store.silent(fn)`. An application that has none of them does not carry
// the part. Nothing tells the build which parts to carry: what is done to a
// store from outside the build, as these tests do it, is what is left over.

// The modules of each build are given from here: nothing is on disk.
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '__runtime_parts__')

const COUNTER = `import { Store } from '@geajs/core'
class Counter extends Store {
  count = 0
  add() { this.count++ }
}
export default new Counter()
`

const QUIET = `import counter from './counter'
globalThis.counter = counter
`

const WATCHING = `import counter from './counter'
globalThis.counter = counter
globalThis.seen = []
counter.observe('count', (count) => globalThis.seen.push(count))
`

interface Counter {
  count: number
  add(): void
  observe(path: string, handler: (count: number) => void): () => void
}

// A store with one field that holds whatever it is given, and a page that shows what `shown` reads of it.
const STOCK = `import { Store } from '@geajs/core'
class Stock extends Store {
  held: any = null
  put(value: unknown) { this.held = value }
}
export default new Stock()
`

const page = (before: string, shown: string) => `import { Component } from '@geajs/core'
import stock from './stock'
${before}
class View extends Component {
  template() { return <p>{${shown}}</p> }
}
globalThis.stock = stock
globalThis.show = () => new View().render(document.querySelector('main'))
`

interface Stock {
  held: any
  put(value: unknown): void
  silent(fn: () => void): void
}

async function bundle(main: string, options?: GeaPluginOptions, entry = 'main.ts'): Promise<string> {
  const files: Record<string, string> = {
    [path.join(DIR, entry)]: main,
    [path.join(DIR, 'counter.ts')]: COUNTER,
    [path.join(DIR, 'stock.ts')]: STOCK,
  }
  const inMemory: Plugin = {
    name: 'in-memory',
    enforce: 'pre',
    resolveId(id, importer) {
      if (files[id]) return id
      if (importer && files[importer] && id.startsWith('.')) return path.resolve(path.dirname(importer), id) + '.ts'
    },
    load(id) {
      return files[id]
    },
  }
  const out = await build({
    configFile: false,
    logLevel: 'silent',
    root: path.dirname(DIR),
    publicDir: false,
    plugins: [inMemory, geaPlugin(options)],
    resolve: { conditions: ['source', 'import', 'module', 'browser', 'default'] },
    build: {
      write: false,
      minify: false,
      lib: { entry: path.join(DIR, entry), formats: ['iife'], name: 'main', fileName: () => 'main.js' },
    },
  })
  const chunk = (Array.isArray(out) ? out[0] : (out as { output: unknown[] })).output.find(
    (c: { fileName: string }) => c.fileName === 'main.js',
  ) as { code: string }
  return chunk.code
}

/** Run the bundle `code` on a page of its own. Returns the store it made, and what its handler was given. */
function run(
  t: TestContext,
  code: string,
): { counter: Counter; seen: number[] | undefined; stock: Stock; show: () => void; text: () => string } {
  const { window } = new JSDOM('<main></main>')
  const globals: Record<string, unknown> = {
    window,
    document: window.document,
    Node: window.Node,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    counter: undefined,
    seen: undefined,
    stock: undefined,
    show: undefined,
  }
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
  const made = globalThis as unknown as { counter: Counter; seen: number[] | undefined; stock: Stock; show: () => void }
  const text = () => window.document.querySelector('p')!.textContent!
  return { counter: made.counter, seen: made.seen, stock: made.stock, show: made.show, text }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const carriesObserve = (code: string) => /runtime\/watch\.ts/.test(code)

describe('store.observe() in a build', () => {
  it('is left out of a build with no module that names observe', async (t) => {
    const code = await bundle(QUIET)
    assert.ok(/runtime\/slots\.ts/.test(code), 'the modules of the runtime are named in the bundle')
    assert.equal(carriesObserve(code), false)
    const { counter } = run(t, code)
    counter.add()
    assert.equal(counter.count, 1)
    // Nothing in the build calls it. Whoever calls it from outside is told so.
    assert.throws(() => counter.observe('count', () => {}), /observe is not in this build/)
    assert.equal(/needs geaPlugin|runtime: \[/.test(code), false, 'no page asks for an option')
  })

  it('is there for a module that names observe', async (t) => {
    const code = await bundle(WATCHING)
    assert.equal(carriesObserve(code), true)
    const { counter, seen } = run(t, code)
    counter.add()
    await settle()
    assert.deepEqual(seen, [1])
  })

  it('is there with the option, for a configuration that still names it', async (t) => {
    const code = await bundle(QUIET, { runtime: ['observe'] })
    assert.equal(carriesObserve(code), true)
    const { counter } = run(t, code)
    const seen: number[] = []
    const off = counter.observe('count', (count) => seen.push(count))
    counter.add()
    await settle()
    assert.deepEqual(seen, [1])
    off()
    counter.add()
    await settle()
    assert.deepEqual(seen, [1])
  })
})

const carriesHeld = (code: string) => /runtime\/held-objects\.ts/.test(code)

describe('a Map, a Set or a Date of a store in a build', () => {
  it('is left out of a build with no module that makes one', async (t) => {
    const code = await bundle(page('', 'stock.held?.size'), undefined, 'main.tsx')
    assert.equal(carriesHeld(code), false)
    const { stock, show, text } = run(t, code)
    stock.put({ size: 3 })
    show()
    assert.equal(text(), '3')
    // One that comes from outside the build is kept as it is, like any object that is no plain one.
    const map = new Map([['a', 1]])
    stock.put(map)
    assert.equal(stock.held, map)
    const inside = new Set([1])
    stock.put({ inside })
    assert.equal(stock.held.inside, inside)
  })

  it('is left out for one that is used up where it is made', async (t) => {
    const made = `const stamp = new Date(0).toISOString()
      const unique = (ids: number[]) => [...new Set(ids)].length
      stock.put({ size: unique([1, 1, 2]) + stamp.length })`
    const code = await bundle(page(made, 'stock.held?.size'), undefined, 'main.tsx')
    assert.equal(carriesHeld(code), false)
    const { show, text } = run(t, code)
    show()
    assert.equal(text(), '26')
  })

  it('is there for a module that makes one', async (t) => {
    const code = await bundle(page(`stock.put(new Map([['a', 1]]))`, 'stock.held.size'), undefined, 'main.tsx')
    assert.equal(carriesHeld(code), true)
    const { stock, show, text } = run(t, code)
    show()
    assert.equal(text(), '1')
    stock.held.set('b', 2)
    await settle()
    assert.equal(text(), '2')
  })

  it('is there with the option, for a configuration that still names it', async (t) => {
    const code = await bundle(page('', 'stock.held?.size'), { runtime: ['collections'] }, 'main.tsx')
    assert.equal(carriesHeld(code), true)
    const { stock, show, text } = run(t, code)
    stock.put(new Set([1]))
    show()
    assert.equal(text(), '1')
    stock.held.add(2)
    await settle()
    assert.equal(text(), '2')
  })
})

const carriesClosed = (code: string) => /runtime\/closed\.ts/.test(code)

describe('a frozen object of a store in a build', () => {
  it('is left out of a build with no module that closes an object', async (t) => {
    const code = await bundle(page('', 'stock.held?.inner.n'), undefined, 'main.tsx')
    assert.equal(carriesClosed(code), false)
    const { stock, show, text } = run(t, code)
    stock.put({ inner: { n: 1 } })
    show()
    assert.equal(text(), '1')
    stock.held.inner.n = 2
    await settle()
    assert.equal(text(), '2')
    // Nothing in the build closes an object. Whoever does so from outside, through a value of the store, is told so.
    assert.throws(() => Object.freeze(stock.held), /freeze is not in this build/)
    assert.throws(() => Object.defineProperty(stock.held, 'x', { value: 1 }), /defineProperty is not in this build/)
    // One that comes closed from outside the build is kept as it is.
    const closed = Object.freeze({ inner: { n: 1 } })
    stock.put(closed)
    assert.equal(stock.held, closed)
    assert.equal(stock.held.inner.n, 1)
  })

  it('is there for a module that closes an object', async (t) => {
    const code = await bundle(
      page('stock.put(Object.freeze({ inner: { n: 1 } }))', 'stock.held.inner.n'),
      undefined,
      'main.tsx',
    )
    assert.equal(carriesClosed(code), true)
    const { stock, show, text } = run(t, code)
    show()
    assert.equal(text(), '1')
    stock.held.inner.n = 2
    await settle()
    assert.equal(text(), '2')
  })

  it('is there with the option, and every part with all of them', async (t) => {
    const code = await bundle(page('', 'stock.held?.inner.n'), { runtime: ['frozen'] }, 'main.tsx')
    assert.equal(carriesClosed(code), true)
    assert.equal(carriesHeld(code), false)
    const { stock, show, text } = run(t, code)
    stock.put(Object.freeze({ inner: { n: 1 } }))
    show()
    assert.equal(text(), '1')
    stock.held.inner.n = 2
    await settle()
    assert.equal(text(), '2')
    const all = await bundle(page('', 'stock.held?.size'), { runtime: 'all' }, 'main.tsx')
    assert.ok(carriesClosed(all) && carriesHeld(all) && carriesObserve(all) && carriesSilent(all))
  })
})

const carriesSilent = (code: string) => /runtime\/silent\.ts/.test(code)

describe('store.silent() in a build', () => {
  it('is left out of a build with no module that names silent', async (t) => {
    const code = await bundle(page('', 'stock.held?.size'), undefined, 'main.tsx')
    assert.equal(carriesSilent(code), false)
    const { stock, show, text } = run(t, code)
    stock.put({ size: 1 })
    show()
    assert.equal(text(), '1')
    // Nothing in the build calls it. Whoever calls it from outside is told so, and nothing is written.
    assert.throws(() => stock.silent(() => stock.put({ size: 2 })), /silent is not in this build/)
    await settle()
    assert.equal(text(), '1')
  })

  it('is there for a module that names silent', async (t) => {
    const code = await bundle(
      page('globalThis.counter = { add: () => stock.silent(() => stock.put({ size: 9 })) }', 'stock.held?.size'),
      undefined,
      'main.tsx',
    )
    assert.equal(carriesSilent(code), true)
    const { stock, show, text, counter } = run(t, code)
    stock.put({ size: 1 })
    show()
    assert.equal(text(), '1')
    counter.add()
    await settle()
    assert.equal(stock.held.size, 9)
    assert.equal(text(), '1')
    stock.put({ size: 2 })
    await settle()
    assert.equal(text(), '2')
  })

  it('is there with the option, for a configuration that still names it', async (t) => {
    const code = await bundle(page('', 'stock.held?.size'), { runtime: ['silent'] }, 'main.tsx')
    assert.equal(carriesSilent(code), true)
    assert.equal(carriesObserve(code), false)
    const { stock, show, text } = run(t, code)
    stock.put({ size: 1 })
    show()
    stock.silent(() => stock.put({ size: 9 }))
    await settle()
    assert.equal(text(), '1')
    stock.put({ size: 2 })
    await settle()
    assert.equal(text(), '2')
  })
})

// Where the runtime asks a part something, the question stands behind a name
// that the build answers: see `BUILD_FLAGS` in the plugin. A build without
// the part answers 0 and a minifier drops the question, and a build that
// has the part anywhere, in any of its chunks, answers 1.

/** The chunks of an application build of `main`, which several chunks can come out of. */
async function chunksOf(main: string, more: Record<string, string>): Promise<string[]> {
  const files: Record<string, string> = {
    [path.join(DIR, 'main.ts')]: main,
    [path.join(DIR, 'counter.ts')]: COUNTER,
    [path.join(DIR, 'stock.ts')]: STOCK,
  }
  for (const [name, text] of Object.entries(more)) files[path.join(DIR, name)] = text
  const inMemory: Plugin = {
    name: 'in-memory',
    enforce: 'pre',
    resolveId(id, importer) {
      if (files[id]) return id
      if (importer && files[importer] && id.startsWith('.')) return path.resolve(path.dirname(importer), id) + '.ts'
    },
    load(id) {
      return files[id]
    },
  }
  const out = await build({
    configFile: false,
    logLevel: 'silent',
    root: path.dirname(DIR),
    publicDir: false,
    plugins: [inMemory, geaPlugin()],
    resolve: { conditions: ['source', 'import', 'module', 'browser', 'default'] },
    build: {
      write: false,
      minify: false,
      modulePreload: false,
      rollupOptions: { input: path.join(DIR, 'main.ts') },
    },
  })
  const output = (Array.isArray(out) ? out[0] : (out as { output: unknown[] })).output as { code?: string }[]
  return output.map((chunk) => chunk.code ?? '')
}

// Where a write is told to a reader, the runtime asks the part for silent
// writes how. A build drops what stands behind a no, minified or not.
const tells = (code: string) => /\bfunction one\(/.test(code)
const asksSilent = (code: string) => /links\.hushed\(/.test(code)

describe('what the runtime asks the build', () => {
  it('is answered with no for a part the build does not carry', async () => {
    const code = await bundle(page('', 'stock.held?.size'), undefined, 'main.tsx')
    assert.equal(/__GEA_(?!PAGE__)[A-Z_]+__/.test(code), false, 'every name is answered')
    assert.equal(tells(code), true)
    assert.equal(asksSilent(code), false)
  })

  it('is answered with yes for a part the build carries', async () => {
    const code = await bundle(page('', 'stock.held?.size'), { runtime: ['silent'] }, 'main.tsx')
    assert.equal(/__GEA_(?!PAGE__)[A-Z_]+__/.test(code), false, 'every name is answered')
    assert.equal(asksSilent(code), true)
  })

  it('is answered with yes where another chunk of the build carries the part', async () => {
    const chunks = await chunksOf(
      `import counter from './counter'
globalThis.counter = counter
globalThis.late = () => import('./late')
`,
      {
        'late.ts': `import stock from './stock'
export const quietly = () => stock.silent(() => stock.put(1))
`,
      },
    )
    assert.ok(chunks.length > 1, 'the build has more than one chunk')
    const telling = chunks.filter(tells)
    assert.equal(telling.length, 1)
    // The part is in a chunk of its own: the chunk that asks does not have it.
    assert.equal(carriesSilent(telling[0]), false)
    assert.equal(chunks.some(carriesSilent), true)
    assert.equal(asksSilent(telling[0]), true)
  })
})
