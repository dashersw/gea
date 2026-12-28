import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, it, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { build } from 'vite'
import { BUILD_FLAGS } from '../../src/build-flags.ts'
import { geaPlugin, type RuntimePart } from '../../src/index.ts'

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
  // `parts`: parts of the runtime that the configuration of the build names.
  how: { outside?: boolean; runtime?: 'all'; parts?: RuntimePart[] } = {},
): Promise<string> {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'gea-build-answers-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [name, text] of Object.entries(modules)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    writeFileSync(path.join(root, name), text)
  }
  const out = await build({
    configFile: false,
    logLevel: 'silent',
    root,
    publicDir: false,
    plugins: [geaPlugin({ runtime: how.runtime ?? how.parts })],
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

/** The files of the package `name`, as an application has them installed. The first of `files` is its entry. */
const dependency = (name: string, files: Record<string, string>, type = 'module'): Record<string, string> => ({
  [`node_modules/${name}/package.json`]: JSON.stringify({ name, type, main: Object.keys(files)[0] }),
  ...Object.fromEntries(Object.entries(files).map(([file, text]) => [`node_modules/${name}/${file}`, text])),
})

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

// A store module the compiler does not write out as a list store: what is
// shown is worked out from the array.
const tasks = `import { Store } from '@geajs/core'
type Task = { id: number; title: string; done: boolean }
class Tasks extends Store {
  filter = 'all'
  tasks: Task[] = []
  add(id: number, title: string) { this.tasks.push({ id, title, done: false }) }
  toggle(id: number) { const task = this.tasks.find((t) => t.id === id); if (task) task.done = !task.done }
  remove(id: number) { this.tasks = this.tasks.filter((t) => t.id !== id) }
  get shown(): Task[] { return this.filter === 'open' ? this.tasks.filter((t) => !t.done) : this.tasks }
  get open() { return this.tasks.filter((t) => !t.done).length }
}
export default new Tasks()
`
// Each row is a component, as in the todo example: a list of elements over
// a store has readers that are called at the write itself (`list-rows`).
const board = (hook = '', extra = '') => `import { Component } from '@geajs/core'
import tasks from './tasks'
function Row({ task }) {
  return <li class={{ done: task.done }}>{task.title}</li>
}
class Board extends Component {
  ${hook}
  template() {
    return <div><ul>{tasks.shown.map(task => <Row key={task.id} task={task} />)}</ul><b>{tasks.open}</b></div>
  }
}
globalThis.tasks = tasks
globalThis.seen = []
${extra}
globalThis.show = () => new Board().render(document.querySelector('main'))
`
// What `slots` does only where the build said yes: it calls a reader at the
// write itself, and it has a second queue.
const asksWrites = (code: string) => /\bsub\.now\(w\)/.test(code)
const asksLate = (code: string) => /\blast\.length\b/.test(code)

async function useBoard(t: TestContext, code: string) {
  const { tasks, seen, show, root } = run(t, code, ['tasks', 'seen', 'show'])
  show()
  const page = () => [...texts(root, 'li'), ...texts(root, 'li.done').map((text) => text + '*'), ...texts(root, 'b')]
  assert.deepEqual(page(), ['0'])
  tasks.add(1, 'one')
  tasks.add(2, 'two')
  tasks.add(3, 'three')
  await settle()
  assert.deepEqual(page(), ['one', 'two', 'three', '3'])
  tasks.toggle(2)
  await settle()
  assert.deepEqual(page(), ['one', 'two', 'three', 'two*', '2'])
  tasks.filter = 'open'
  await settle()
  assert.deepEqual(page(), ['one', 'three', '2'])
  tasks.filter = 'all'
  tasks.tasks.sort((a: { title: string }, b: { title: string }) => (a.title < b.title ? -1 : 1))
  await settle()
  assert.deepEqual(page(), ['one', 'three', 'two', 'two*', '2'])
  tasks.tasks.splice(0, 1)
  tasks.tasks[0].title = 'THREE'
  await settle()
  assert.deepEqual(page(), ['THREE', 'two', 'two*', '1'])
  tasks.remove(3)
  await settle()
  assert.deepEqual(page(), ['two', 'two*', '0'])
  return { tasks, seen, root }
}

describe('what a write was, in a build', () => {
  it('is not put together where nothing is called at the write itself', async (t) => {
    const code = await bundle(t, { 'tasks.ts': tasks, 'main.tsx': board() })
    assert.equal(/\b__commitRows\b/.test(code), false, 'the store module is no list store')
    assert.equal(carries(code, 'array-methods'), true)
    assert.equal(asksWrites(code), false, 'a reader is called at the write')
    assert.equal(asksLate(code), false, 'the second queue')
    await useBoard(t, code)
  })

  it('is, where a store is observed', async (t) => {
    const code = await bundle(t, {
      'tasks.ts': tasks,
      'main.tsx': board(
        '',
        `tasks.observe('tasks', (value, changes) => globalThis.seen.push(value.length + ':' + changes.map((c) => c.type).join()))`,
      ),
    })
    assert.equal(asksWrites(code), true)
    const { tasks: store, seen } = await useBoard(t, code)
    assert.ok(seen.length > 0)
    seen.length = 0
    store.add(9, 'nine')
    await settle()
    assert.deepEqual(seen, ['2:append'])
  })

  it('is, where a store writes silently', async (t) => {
    const code = await bundle(t, {
      'tasks.ts': tasks,
      'main.tsx': board('', `globalThis.quiet = () => tasks.silent(() => tasks.add(7, 'seven'))`),
    })
    assert.equal(asksWrites(code), true)
    const { root } = await useBoard(t, code)
    ;(globalThis as any).quiet()
    await settle()
    assert.deepEqual(texts(root, 'li'), ['two'])
  })

  it('goes with the second queue where a component has an onItemSync', async (t) => {
    const code = await bundle(t, {
      'tasks.ts': tasks,
      'main.tsx': board(
        `onItemSync(id, index) { globalThis.seen.push(id + ':' + document.querySelectorAll('main li').length) }`,
      ),
    })
    assert.equal(asksLate(code), true)
    const { tasks: store, seen } = await useBoard(t, code)
    seen.length = 0
    store.add(9, 'nine')
    await settle()
    assert.deepEqual(seen, ['L0:2'])
  })
})

// A store whose arrays are searched, and changed by no method that a module names.
const marks = `import { Store } from '@geajs/core'
class Marks extends Store {
  rows = [1, 2, 3]
  marked: number[] = []
  mark(id: number) { this.marked = [...this.marked, id] }
}
export default new Marks()
`
const marksPage = (extra = '') => `import { Component } from '@geajs/core'
import marks from './marks'
class Page extends Component {
  template() {
    return <ul>{marks.rows.map(id => <li key={id} class={{ on: marks.marked.includes(id) }}>{id}</li>)}</ul>
  }
}
globalThis.marks = marks
${extra}
globalThis.show = () => new Page().render(document.querySelector('main'))
`
// What runs a method that changes an array, in `array-methods`.
const runsChanges = (code: string) => /\bmutate\(obj, keptOf\(obj\), name, args\)/.test(code)

describe('the methods that change an array, in a build', () => {
  // The page is right either way: without that code a change is the writes
  // the method makes. `deletes`: the methods that take a place away from the
  // array are called as well. Their writes include a `delete`, which is the
  // `keys` part's.
  async function useMarks(t: TestContext, code: string, deletes = true) {
    const { marks: store, show, root } = run(t, code, ['marks', 'show'])
    show()
    const page = () => [...texts(root, 'li'), ...texts(root, 'li.on').map((text) => text + '*')]
    assert.deepEqual(page(), ['1', '2', '3'])
    store.mark(2)
    await settle()
    assert.deepEqual(page(), ['1', '2', '3', '2*'])
    assert.equal(store.rows.push(4, 5), 5)
    store.marked.push(5)
    await settle()
    assert.deepEqual(page(), ['1', '2', '3', '4', '5', '2*', '5*'])
    if (deletes) assert.deepEqual(store.rows.splice(1, 2), [2, 3])
    else store.rows = store.rows.filter((id: number) => id !== 2 && id !== 3)
    await settle()
    assert.deepEqual(page(), ['1', '4', '5', '5*'])
    assert.equal(store.rows.unshift(9), 4)
    store.rows.sort((a: number, b: number) => b - a)
    await settle()
    assert.deepEqual(page(), ['9', '5', '4', '1', '5*'])
    store.rows.reverse()
    await settle()
    assert.deepEqual(page(), ['1', '4', '5', '9', '5*'])
    if (deletes) {
      assert.equal(store.rows.pop(), 9)
      assert.equal(store.rows.shift(), 1)
    } else {
      store.rows.length = 3
      store.rows = store.rows.slice(1)
    }
    await settle()
    assert.deepEqual(page(), ['4', '5', '5*'])
    assert.equal(store.rows.indexOf(5), 1)
    assert.equal(store.marked.includes(5), true)
    return store
  }

  it('are left to the array where no module names one', async (t) => {
    const code = await bundle(t, { 'marks.ts': marks, 'main.tsx': marksPage() })
    assert.equal(carries(code, 'array-methods'), true, 'a search is run by the part')
    assert.equal(runsChanges(code), false)
    const store = await useMarks(t, code, false)
    // As in a build with none of the part: nothing in it takes a place away from an array.
    assert.throws(() => store.rows.pop(), /delete is not in this build/)
  })

  it('are left to the array, with the part that deletes a key', async (t) => {
    const code = await bundle(t, { 'marks.ts': marks, 'main.tsx': marksPage() }, { parts: ['keys'] })
    assert.equal(runsChanges(code), false)
    await useMarks(t, code)
  })

  it('are run by the part where a module names one', async (t) => {
    const code = await bundle(t, {
      'marks.ts': marks,
      'main.tsx': marksPage(`globalThis.drop = () => marks.rows.pop()`),
    })
    assert.equal(runsChanges(code), true)
    await useMarks(t, code)
  })

  it('are run by the part where a dependency names one', async (t) => {
    const code = await bundle(t, {
      'marks.ts': marks,
      'main.tsx': marksPage(`import { drop } from 'lists'\nglobalThis.drop = () => drop(marks.rows)`),
      ...dependency('lists', { 'index.js': `export const drop = (list) => list.pop()\n` }),
    })
    assert.equal(runsChanges(code), true)
    await useMarks(t, code)
  })

  it('are left to the array where a dependency names none', async (t) => {
    const code = await bundle(t, {
      'marks.ts': marks,
      'main.tsx': marksPage(`import { twice } from 'sums'\nglobalThis.twice = twice`),
      ...dependency('sums', { 'index.js': `export const twice = (n) => n * 2\n` }),
    })
    assert.equal(runsChanges(code), false)
    assert.equal(carries(code, 'key-traps'), false)
    await useMarks(t, code, false)
  })

  it('are run by the part where the configuration names it', async (t) => {
    const code = await bundle(t, { 'marks.ts': marks, 'main.tsx': marksPage() }, { parts: ['methods'] })
    assert.equal(runsChanges(code), true)
    await useMarks(t, code)
  })
})

// A store with one field that holds whatever it is given, and a page that shows what `shown` reads of it.
const stock = `import { Store } from '@geajs/core'
class Stock extends Store {
  held: any = null
  put(value: unknown) { this.held = value }
}
export default new Stock()
`
const stockPage = (before: string, shown: string) => `import { Component } from '@geajs/core'
import stock from './stock'
${before}
class View extends Component {
  template() { return <p>{${shown}}</p> }
}
globalThis.stock = stock
globalThis.show = () => new View().render(document.querySelector('main'))
`
const PART_MODULES = ['watch', 'held-objects', 'closed', 'silent', 'array-methods', 'key-traps']

// Nobody tells a build which parts of the runtime to carry. A dependency
// that is bundled with the application is a module of the build like any
// other: what it does to a store has the build carry the part for it.
describe('what a dependency does to a store, in a build', () => {
  const page = (t: TestContext, code: string) => {
    const made = run(t, code, ['stock', 'show', 'seen', 'act'])
    return { ...made, text: () => made.root.querySelector('p')!.textContent }
  }

  it('carries no part for a dependency that names none', async (t) => {
    const code = await bundle(t, {
      'stock.ts': stock,
      'main.tsx': stockPage(`import { twice } from 'sums'\nstock.put({ size: twice(2) })`, 'stock.held.size'),
      ...dependency('sums', { 'index.js': `export const twice = (n) => n * 2\n` }),
    })
    for (const part of PART_MODULES) assert.equal(carries(code, part), false, part)
    assert.equal(/needs geaPlugin|runtime: \[/.test(code), false, 'no page asks for an option')
    const { stock: store, show, text } = page(t, code)
    show()
    assert.equal(text(), '4')
    store.put({ size: 5 })
    await settle()
    assert.equal(text(), '5')
  })

  it('follows a Map that a dependency makes', async (t) => {
    const code = await bundle(t, {
      'stock.ts': stock,
      'main.tsx': stockPage(`import { table } from 'tables'\nstock.put(table())`, 'stock.held.size'),
      ...dependency('tables', { 'index.js': `export const table = () => new Map([['a', 1]])\n` }),
    })
    assert.equal(carries(code, 'held-objects'), true)
    const { stock: store, show, text } = page(t, code)
    show()
    assert.equal(text(), '1')
    store.held.set('b', 2)
    await settle()
    assert.equal(text(), '2')
  })

  it('follows an object that a dependency freezes', async (t) => {
    const code = await bundle(t, {
      'stock.ts': stock,
      'main.tsx': stockPage(
        `import { fixed } from 'fixes'\nstock.put(fixed({ inner: { n: 1 } }))`,
        'stock.held.inner.n',
      ),
      ...dependency('fixes', { 'index.js': `export const fixed = (value) => Object.freeze(value)\n` }),
    })
    assert.equal(carries(code, 'closed'), true)
    const { stock: store, show, text } = page(t, code)
    show()
    assert.equal(text(), '1')
    store.held.inner.n = 2
    await settle()
    assert.equal(text(), '2')
  })

  it('has observe and silent for a dependency that calls them', async (t) => {
    const code = await bundle(t, {
      'stock.ts': stock,
      'main.tsx': stockPage(
        `import { quietly, watch } from 'watchers'
globalThis.seen = []
watch(stock, 'held', globalThis.seen)
globalThis.act = (value) => quietly(stock, () => stock.put(value))`,
        'stock.held',
      ),
      ...dependency('watchers', {
        'index.js': `export const watch = (store, path, seen) => store.observe(path, (value) => seen.push(value))
export const quietly = (store, fn) => store.silent(fn)
`,
      }),
    })
    assert.equal(carries(code, 'watch'), true)
    assert.equal(carries(code, 'silent'), true)
    const { stock: store, show, text, seen, act } = page(t, code)
    store.put(1)
    show()
    await settle()
    assert.deepEqual(seen, [1])
    act(2)
    await settle()
    assert.equal(store.held, 2)
    assert.deepEqual(seen, [1])
    assert.equal(text(), '1')
    store.put(3)
    await settle()
    assert.deepEqual(seen, [1, 3])
    assert.equal(text(), '3')
  })

  it('searches an array and deletes a key for a dependency that does', async (t) => {
    const code = await bundle(t, {
      'stock.ts': stock,
      'main.tsx': stockPage(
        `import { drop, has } from 'picks'
stock.put({ rows: [{ id: 1 }], extra: 'there' })
globalThis.seen = () => has(stock.held.rows, stock.held.rows[0])
globalThis.act = () => drop(stock.held, 'extra')`,
        `stock.held.extra ?? 'gone'`,
      ),
      ...dependency('picks', {
        'index.js': `export const has = (list, item) => list.includes(item)
export const drop = (object, key) => delete object[key]
`,
      }),
    })
    assert.equal(carries(code, 'array-methods'), true)
    assert.equal(carries(code, 'key-traps'), true)
    const { show, text, seen, act } = page(t, code)
    show()
    assert.equal(text(), 'there')
    assert.equal(seen(), true)
    act()
    await settle()
    assert.equal(text(), 'gone')
  })

  // An old-style module cannot be given an import of the part. It is read from the module that imports it.
  for (const [kind, entry, type] of [
    ['a CommonJS file', 'index.js', 'commonjs'],
    ['a .cjs file', 'index.cjs', 'module'],
  ]) {
    it(`reads an old-style dependency, ${kind}, and what it requires`, async (t) => {
      const table = entry.replace('index', 'table')
      const code = await bundle(t, {
        'stock.ts': stock,
        'main.tsx': stockPage(
          `import old from 'old-style'
stock.put(old.table())
globalThis.seen = []
old.watch(stock, 'held', globalThis.seen)`,
          'stock.held.size',
        ),
        ...dependency(
          'old-style',
          {
            [entry]: `const { table } = require('./${table}')
module.exports = { table, watch: (store, path, seen) => store.observe(path, (value) => seen.push(value)) }
`,
            [table]: `exports.table = () => new Map([['a', 1]])\n`,
          },
          type,
        ),
      })
      assert.equal(carries(code, 'held-objects'), true)
      assert.equal(carries(code, 'watch'), true)
      const { stock: store, show, text, seen } = page(t, code)
      show()
      assert.equal(text(), '1')
      store.held.set('b', 2)
      await settle()
      assert.equal(text(), '2')
      assert.equal(seen.length, 1)
      store.put(new Map())
      await settle()
      assert.equal(seen.length, 2)
      assert.equal(text(), '0')
    })
  }

  // No module names what defines the field of a class: the language does it.
  it('tells of a field that a class declares once its component is read', async (t) => {
    const code = await bundle(t, {
      'main.tsx': `import { Component } from '@geajs/core'
class Base extends Component {
  constructor(props) {
    super(props)
    this.render(document.querySelector('main'))
  }
  template() { return <p>{this.count ?? 'none'}</p> }
}
class Late extends Base {
  count = 1
}
globalThis.show = () => { globalThis.stock = new Late() }
`,
    })
    assert.equal(carries(code, 'closed'), false)
    const made = page(t, code)
    made.show()
    await settle()
    assert.equal(made.text(), '1')
    ;(globalThis as any).stock.count = 2
    await settle()
    assert.equal(made.text(), '2')
  })
})

describe('the readers a build looks for', () => {
  const srcDir = path.join(packagesDir, 'gea/src')
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? sources(path.join(dir, entry.name))
        : /\.ts$/.test(entry.name) && !/\.(test|d)\.ts$/.test(entry.name)
          ? [path.join(dir, entry.name)]
          : [],
    )
  // The code of a module, without what it says in comments.
  const code = (file: string) =>
    readFileSync(path.join(srcDir, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
  const naming = (word: RegExp) =>
    sources(srcDir)
      .map((file) => path.relative(srcDir, file).split(path.sep).join('/'))
      .filter((file) => word.test(code(file)))
      .sort()
  const carried = (name: string) => BUILD_FLAGS.find(([flag]) => flag === name)![1]

  it('finds every reader that is called at the write itself', () => {
    // Who calls such a reader, and who has something else of that name.
    const calls = ['runtime/silent.ts', 'runtime/slots.ts', 'runtime/with-tracking.ts']
    const other = ['router/link.ts', 'runtime/closed.ts', 'runtime/component-parts.ts']
    const readers = naming(/(?<!Date\.|performance\.)\bnow\b/).filter(
      (file) => !calls.includes(file) && !other.includes(file),
    )
    // A module that comes to name one is put in one of the three lists.
    assert.deepEqual(readers, [
      'runtime/compiled-lean-store.ts',
      'runtime/component-props.ts',
      'runtime/keyed-list/field-rows.ts',
      'runtime/list-rows.ts',
      'runtime/watch.ts',
    ])
    for (const file of readers) assert.match(code(file), carried('__GEA_WRITES__'), file)
    // What every build with a store carries does not look like one.
    for (const file of ['runtime/slots.ts', 'runtime/with-tracking.ts']) {
      assert.doesNotMatch(code(file), carried('__GEA_WRITES__'), file)
    }
  })

  it('finds the one reader that runs once every other has', () => {
    const late = naming(/\benqueue\([^()]*,\s*true\)/)
    assert.deepEqual(late, ['runtime/keyed-list/with-list-sync.ts'])
    assert.match(code(late[0]), carried('__GEA_LATE__'))
  })
})
