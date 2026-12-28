#!/usr/bin/env node
// What a small application costs when it is built with the Gea plugin: the
// size of its bundle, minified and compressed, and which module and which
// function of the runtime each byte belongs to.
//
//   node --import tsx scripts/bundle-sizes.mjs [app ...]
//       The working tree, built from source.
//
//   node scripts/bundle-sizes.mjs --standalone [app ...] | (cd <folder> && node --input-type=module -)
//       The same report for the packages installed in <folder>, which has
//       @geajs/core, @geajs/vite-plugin and vite in its node_modules: a
//       published version to compare with. The sources of the applications
//       travel inside the script.
//
// Applications:
//   hello     examples/hello-world
//   router    examples/hello-world-router
//   counter   one store with one number, one component with a button
//   todo      examples/todo
//   <folder>  any other example, by the name of its folder in examples/
//   speed-<component|element>-<lists>x<rows>
//             a page with that many lists, for `scripts/list-speed.mjs`
//   bench     the keyed js-framework-benchmark entry, read from the checkout
//             that JSFB names, at the commit JSFB_REF names (default HEAD)
//             (JSFB_REF=files: as the files stand in that folder)
//
// Environment:
//   DETAIL=1          list the functions of each module, largest first
//   FLOOR=<bytes>     the smallest function listed (default 80)
//   DUMP=<app>        print the bundle of that application, not minified
//   DUMPMIN=<app>     print it minified
//   BUNDLE=1          print the minified bundle of the first application, and nothing else
//   BUNDLE=raw        the same, not minified
//   PARTS=<a,b>       parts of the runtime the build is told to carry: the plugin's `runtime` option
//
// Nothing is written to disk: the applications are given to the bundler from
// memory, and the bundles are measured where they are.

import fs from 'node:fs'
import { execFileSync } from 'node:child_process'

const read = (path) => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8')

function sources(name) {
  const from = (dir, files) => Object.fromEntries(files.map((file) => [file, read(dir + file)]))
  if (name === 'hello') return [from('examples/hello-world/src/', ['app.tsx', 'main.ts']), 'main.ts']
  if (name === 'router') return [from('examples/hello-world-router/src/', ['app.tsx', 'main.ts']), 'main.ts']
  if (name === 'todo') {
    const files = from('examples/todo/', [
      'todo-store.ts',
      'todo-app.tsx',
      'components/TodoItem.tsx',
      'components/TodoInput.tsx',
      'components/TodoFilters.tsx',
      'main.ts',
    ])
    files['main.ts'] = files['main.ts'].replace("import './styles.css'\n", '')
    return [files, 'main.ts']
  }
  if (name === 'counter') {
    return [
      {
        'store.ts':
          "import { Store } from '@geajs/core'\nclass S extends Store {\n  count = 0\n  inc() { this.count++ }\n}\nexport default new S()\n",
        'app.tsx':
          "import { Component } from '@geajs/core'\nimport store from './store'\nexport default class App extends Component {\n  template() {\n    return <div><span>{store.count}</span><button click={() => store.inc()}>+</button></div>\n  }\n}\n",
        'main.ts': "import App from './app'\nnew App().render(document.body)\n",
      },
      'main.ts',
    ]
  }
  // lists-<component|element>-<n>: one component with n lists over n fields of
  // one store, to see what each further list costs. The rows are components
  // of a class, or plain elements.
  const lists = /^lists-(component|element)-(\d+)$/.exec(name)
  if (lists) {
    const n = +lists[2]
    const each = (line) => Array.from({ length: n }, (_, i) => line(i)).join('\n')
    const row = lists[1] === 'component' ? '<Row key={i.id} item={i} />' : '<li key={i.id}>{i.name}</li>'
    return [
      {
        'store.ts': `import { Store } from '@geajs/core'\nclass S extends Store {\n${each((i) => `  a${i} = [{ id: 1, name: 'x' }]`)}\n}\nexport default new S()\n`,
        'Row.tsx':
          "import { Component } from '@geajs/core'\nexport default class Row extends Component {\n  template({ item }) {\n    return <li>{item.name}</li>\n  }\n}\n",
        'app.tsx': `import { Component } from '@geajs/core'\nimport store from './store'\nimport Row from './Row'\nexport default class App extends Component {\n  template() {\n    return <div>\n${each((i) => `<ul>{store.a${i}.map((i) => ${row})}</ul>`)}\n</div>\n  }\n}\n`,
        'main.ts': "import App from './app'\nnew App().render(document.body)\n",
      },
      'main.ts',
    ]
  }
  // speed-<component|element>-<lists>x<rows>: a page with that many lists,
  // each over a field of one store, and the store on `window.__store`:
  // `scripts/list-speed.mjs` times what its methods do to the page.
  const speed = /^speed-(component|element)-(\d+)x\d+$/.exec(name)
  if (speed) {
    const n = +speed[2]
    const each = (line) => Array.from({ length: n }, (_, i) => line(i)).join('\n')
    const all = (body) => `for (let i = 0; i < ${n}; i++) { ${body} }`
    const row =
      speed[1] === 'component'
        ? '<Row key={r.id} item={r} />'
        : '<li key={r.id}><span>{r.id}</span><a>{r.name}</a></li>'
    return [
      {
        'store.ts': `import { Store } from '@geajs/core'
let next = 1
const build = (n) => Array.from({ length: n }, () => ({ id: next, name: 'row ' + next++ }))
class S extends Store {
${each((i) => `  a${i} = []`)}
  create(n) { ${all("this['a' + i] = build(n)")} }
  update() { ${all("const a = this['a' + i]; for (let j = 0; j < a.length; j += 10) a[j].name += '!'")} }
  swap() { ${all("const a = this['a' + i]; const last = a.length - 2; if (last > 1) { const row = a[1]; a[1] = a[last]; a[last] = row }")} }
  remove() { ${all("this['a' + i].splice(1, 1)")} }
  append(n) { ${all("this['a' + i].push(...build(n))")} }
  clear() { ${all("this['a' + i] = []")} }
}
export default new S()
`,
        'Row.tsx':
          "import { Component } from '@geajs/core'\nexport default class Row extends Component {\n  template({ item }) {\n    return <li><span>{item.id}</span><a>{item.name}</a></li>\n  }\n}\n",
        'app.tsx': `import { Component } from '@geajs/core'\nimport store from './store'\nimport Row from './Row'\nexport default class App extends Component {\n  template() {\n    return <div>\n${each((i) => `<ul>{store.a${i}.map((r) => ${row})}</ul>`)}\n</div>\n  }\n}\n`,
        'main.ts':
          "import App from './app'\nimport store from './store'\nnew App().render(document.body)\nwindow.__store = store\n",
      },
      'main.ts',
    ]
  }
  // components-<n>: n components of a class, each in a file of its own with a
  // text, a condition and a click, to see what each further component costs.
  const components = /^components-(\d+)$/.exec(name)
  if (components) {
    const n = +components[1]
    const ids = Array.from({ length: n }, (_, i) => i)
    const files = {
      'store.ts':
        "import { Store } from '@geajs/core'\nclass S extends Store {\n  count = 0\n  inc() {\n    this.count++\n  }\n}\nexport default new S()\n",
      'app.tsx': `import { Component } from '@geajs/core'\n${ids.map((i) => `import C${i} from './c${i}'`).join('\n')}\nexport default class App extends Component {\n  template() {\n    return <div>${ids.map((i) => `<C${i} label="l${i}" />`).join('')}</div>\n  }\n}\n`,
      'main.ts': "import App from './app'\nnew App().render(document.body)\n",
    }
    for (const i of ids) {
      files[`c${i}.tsx`] =
        `import { Component } from '@geajs/core'\nimport store from './store'\nexport default class C${i} extends Component {\n  template({ label }) {\n    return <section class="c${i}"><h2>{label}</h2><p>{store.count}</p>{store.count > ${i} && <b>over ${i}</b>}<button click={() => store.inc()}>add</button></section>\n  }\n}\n`
    }
    return [files, 'main.ts']
  }
  if (name === 'globals') {
    // What `dist/gea-runtime.js` holds: the runtime for pages with no build step.
    const entry = new URL('../packages/gea/src/runtime-only-browser.ts', import.meta.url).pathname
    return [{ 'main.ts': `export * from ${JSON.stringify(entry)}\n` }, 'main.ts']
  }
  if (name === 'bench') {
    const checkout = process.env.JSFB
    if (!checkout) throw new Error('bench: set JSFB to a checkout of js-framework-benchmark')
    const ref = process.env.JSFB_REF || 'HEAD'
    // JSFB_REF=files: the entry as it stands in the folder, committed or not.
    const show = (file) =>
      ref === 'files'
        ? fs.readFileSync(`${checkout}/frameworks/keyed/gea/src/${file}`, 'utf8')
        : execFileSync('git', ['-C', checkout, 'show', `${ref}:frameworks/keyed/gea/src/${file}`], { encoding: 'utf8' })
    return [
      { 'main.js': show('main.js'), 'benchmark.js': show('benchmark.js'), 'store.ts': show('store.ts') },
      'main.js',
    ]
  }
  // Any other example, by the name of its folder: its sources, without its styles.
  const dir = `examples/${name}/`
  const there = (file) => fs.existsSync(new URL('../' + file, import.meta.url))
  if (there(dir)) {
    const base = there(dir + 'src/main.ts') ? dir + 'src/' : dir
    const names = fs
      .readdirSync(new URL('../' + base, import.meta.url), { recursive: true })
      .filter((file) => /\.(tsx?|jsx?)$/.test(file) && !/node_modules|dist\/|tests?\/|\.config\.|\.d\.ts$/.test(file))
    const files = from(base, names)
    for (const file in files) files[file] = files[file].replace(/^import '[^']+\.css'\n/gm, '')
    return [files, 'main.ts']
  }
  throw new Error(`no application called ${name}`)
}

// Everything below runs where the bundles are built: here, or in the folder
// a standalone script is run in.
async function report(APPS, standalone) {
  const fs = (await import('node:fs')).default
  const path = (await import('node:path')).default
  const zlib = (await import('node:zlib')).default
  const { syncBuiltinESMExports } = await import('node:module')

  // The applications are files that are not there.
  const ROOT = process.cwd()
  const VROOT = path.join(ROOT, '__sizes__')
  const files = new Map()
  const isV = (p) => typeof p === 'string' && (p === VROOT || p.startsWith(VROOT + '/'))
  const isVDir = (p) => p === VROOT || [...files.keys()].some((k) => k.startsWith(p + '/'))
  const real = { existsSync: fs.existsSync, readFileSync: fs.readFileSync, statSync: fs.statSync }
  fs.existsSync = (p) => (isV(p) ? files.has(p) || isVDir(p) : real.existsSync(p))
  fs.readFileSync = (p, o) => {
    if (!isV(p)) return real.readFileSync(p, o)
    if (!files.has(p)) throw Object.assign(new Error('ENOENT: ' + p), { code: 'ENOENT' })
    const s = files.get(p)
    return o && (typeof o === 'string' || o.encoding) ? s : Buffer.from(s)
  }
  fs.statSync = (p, o) => {
    if (!isV(p)) return real.statSync(p, o)
    if (files.has(p)) return { isFile: () => true, isDirectory: () => false, mtimeMs: 1, size: files.get(p).length }
    if (isVDir(p)) return { isFile: () => false, isDirectory: () => true, mtimeMs: 1, size: 0 }
    throw Object.assign(new Error('ENOENT: ' + p), { code: 'ENOENT' })
  }
  syncBuiltinESMExports()

  const { build } = await import('vite')
  const { geaPlugin } = await import(
    standalone ? '@geajs/vite-plugin' : path.join(ROOT, 'packages/vite-plugin-gea/src/index.ts')
  )
  const { minifySync } = await import('rolldown/utils')
  const { parseAst } = await import('rolldown/parseAst')

  const inMemory = {
    name: 'in-memory',
    enforce: 'pre',
    resolveId(id, importer) {
      if (isV(id) && files.has(id)) return id
      if (importer && isV(importer) && id.startsWith('.')) {
        const base = path.resolve(path.dirname(importer), id)
        for (const file of [base, base + '.ts', base + '.tsx', base + '.js', base + '.jsx']) {
          if (files.has(file)) return file
        }
      }
    },
    load(id) {
      if (files.has(id)) return files.get(id)
    },
  }

  async function bundle(name, minify) {
    const [src, main] = APPS[name]
    const dir = path.join(VROOT, name)
    for (const [file, text] of Object.entries(src)) files.set(path.join(dir, file), text)
    const entry = path.join(dir, main)
    const out = await build({
      configFile: false,
      logLevel: 'silent',
      root: dir,
      publicDir: false,
      // As the builds of the core package set it: see `runtime/page.ts`.
      define: { __GEA_PAGE__: name === 'globals' ? 'true' : 'undefined' },
      plugins: [inMemory, geaPlugin(process.env.PARTS ? { runtime: process.env.PARTS.split(',') } : {})],
      // `BUILT=1`: the runtime as the package has it once it is built, and not its source files.
      resolve:
        standalone || process.env.BUILT ? {} : { conditions: ['source', 'import', 'module', 'browser', 'default'] },
      // `FORMAT=app`: an application build, as `vite build` makes one of a page, and not one file for a script tag.
      build: process.env.FORMAT
        ? {
            write: false,
            minify,
            modulePreload: false,
            rollupOptions: { input: entry, output: { entryFileNames: 'main.js' } },
          }
        : { write: false, minify, lib: { entry, formats: ['iife'], name: 'main', fileName: () => 'main.js' } },
    })
    return (Array.isArray(out) ? out[0] : out).output.find((chunk) => chunk.fileName === 'main.js').code
  }

  // A published package is one minified file with a source map: the map says
  // which source module each of its declarations came from.
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  function decode(mappings) {
    const lines = []
    let source = 0
    let name = 0
    for (const line of mappings.split(';')) {
      const segments = []
      let column = 0
      for (const segment of line.split(',')) {
        if (!segment) continue
        const values = []
        let shift = 0
        let value = 0
        for (const ch of segment) {
          const digit = B64.indexOf(ch)
          value += (digit & 31) * 2 ** shift
          if (digit & 32) shift += 5
          else {
            values.push(value % 2 ? -Math.floor(value / 2) : value / 2)
            shift = 0
            value = 0
          }
        }
        column += values[0]
        if (values.length > 1) {
          source += values[1]
          if (values.length > 4) name += values[4]
          segments.push([column, source, values.length > 4 ? name : -1])
        }
      }
      lines.push(segments)
    }
    return lines
  }
  const origin = new Map()
  const DIST = path.join(ROOT, 'node_modules/@geajs/core/dist')
  if (standalone && real.existsSync(DIST)) {
    for (const file of fs.readdirSync(DIST)) {
      if (!file.endsWith('.mjs')) continue
      const code = real.readFileSync(path.join(DIST, file), 'utf8')
      let map
      try {
        map = JSON.parse(real.readFileSync(path.join(DIST, file + '.map'), 'utf8'))
      } catch {
        continue
      }
      const lines = decode(map.mappings)
      const starts = [0]
      for (let i = 0; i < code.length; i++) if (code[i] === '\n') starts.push(i + 1)
      const at = (offset) => {
        let line = 0
        while (line + 1 < starts.length && starts[line + 1] <= offset) line++
        const column = offset - starts[line]
        let best
        for (const segment of lines[line] || []) {
          if (segment[0] <= column) best = segment
          else break
        }
        return best
      }
      const names = new Map()
      const note = (id, offset) => {
        const segment = at(offset)
        names.set(
          id,
          segment
            ? {
                src: map.sources[segment[1]].replace(/^.*\/src\//, ''),
                name: segment[2] >= 0 ? map.names[segment[2]] : '',
              }
            : { src: '?', name: '' },
        )
      }
      for (const statement of parseAst(code).body) {
        const d = statement.type.startsWith('Export') && statement.declaration ? statement.declaration : statement
        if (d.type === 'FunctionDeclaration' || d.type === 'ClassDeclaration') note(d.id.name, d.id.start)
        else if (d.type === 'VariableDeclaration') {
          for (const v of d.declarations) if (v.id.type === 'Identifier') note(v.id.name, v.id.start)
        }
      }
      origin.set(file, names)
    }
  }

  const minified = (code) => {
    try {
      return minifySync('x.js', code, { mangle: { toplevel: true }, compress: { unused: false } }).code.length
    } catch {
      return code.length
    }
  }
  const brotli = (code) =>
    zlib.brotliCompressSync(code, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }).length
  const FLOOR = +process.env.FLOOR || 80
  const DETAIL = !!process.env.DETAIL

  if (process.env.BUNDLE) return process.stdout.write(await bundle(Object.keys(APPS)[0], process.env.BUNDLE !== 'raw'))
  for (const name of Object.keys(APPS)) {
    const min = await bundle(name, true)
    const raw = await bundle(name, false)
    console.log(
      `### ${name}: ${min.length} B minified, ${brotli(min)} B brotli, ${zlib.gzipSync(min, { level: 9 }).length} B gzip`,
    )
    const by = new Map()
    const add = (src, label, size) => {
      const entry = by.get(src) || by.set(src, { sum: 0, items: [] }).get(src)
      entry.sum += size
      entry.items.push([size, label])
    }
    for (const part of raw.split('//#region ').slice(1)) {
      const newline = part.indexOf('\n')
      const id = part.slice(0, newline).trim()
      const end = part.indexOf('//#endregion')
      const code = part.slice(newline + 1, end < 0 ? undefined : end)
      const file = id
        .replace(/^.*node_modules\//, '')
        .replace(/^.*packages\/gea\/src\//, '')
        .replace(/^.*packages\//, '')
        .replace(/^.*__sizes__\/[^/]+\//, 'app:')
      if (file.startsWith('app:')) {
        add(file, '', minified(code))
        continue
      }
      const names = origin.get(path.basename(id))
      let body
      try {
        body = parseAst(code).body
      } catch {
        add(file, '', minified(code))
        continue
      }
      const where = (declared) => {
        const known = names && names.get(declared.replace(/\$\d+$/, ''))
        return known ? [known.src, known.name || declared] : [file, declared]
      }
      for (const statement of body) {
        if (statement.type === 'VariableDeclaration') {
          for (const v of statement.declarations) {
            const [src, label] = where(v.id.type === 'Identifier' ? v.id.name : '(pattern)')
            add(src, label, minified('var ' + code.slice(v.start, v.end) + ';'))
          }
        } else if (statement.type === 'FunctionDeclaration' || statement.type === 'ClassDeclaration') {
          const [src, label] = where(statement.id.name)
          add(src, label, minified(code.slice(statement.start, statement.end)))
        } else add(file, '(statement)', minified(code.slice(statement.start, statement.end)))
      }
    }
    let total = 0
    for (const [src, entry] of [...by].sort((a, b) => b[1].sum - a[1].sum)) {
      total += entry.sum
      const listed = DETAIL
        ? entry.items
            .filter((item) => item[0] >= FLOOR && item[1])
            .sort((a, b) => b[0] - a[0])
            .map((item) => `${item[1]} ${item[0]}`)
            .join(', ')
        : ''
      console.log(String(entry.sum).padStart(7) + '  ' + src + (listed ? `   [${listed}]` : ''))
    }
    console.log(String(total).padStart(7) + '  (sum of the parts, each minified alone)')
    if (process.env.DUMP === name) console.log(raw)
    if (process.env.DUMPMIN === name) console.log(min)
  }
}

const args = process.argv.slice(2)
const standalone = args.includes('--standalone')
const wanted = args.filter((arg) => !arg.startsWith('--'))
const APPS = Object.fromEntries(
  (wanted.length ? wanted : ['hello', 'counter', 'todo', 'router']).map((name) => [name, sources(name)]),
)

if (standalone) {
  process.stdout.write(`const APPS = ${JSON.stringify(APPS)}\nawait (${report.toString()})(APPS, true)\n`)
} else {
  await report(APPS, false)
}
