import { existsSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, resolve } from 'node:path'
import { keepsCollection } from './keeps-collection.ts'

// Six parts of the store runtime are carried by a build only where the page
// uses them: `observe`, a Map, a Set or a Date in a store, an object in a
// store that is closed, `silent`, the methods of arrays, and what is asked
// of one key. Code uses a part only where it names what the part is for, so
// every module that goes into the build is read for those names: the
// application's own and those of the dependencies that are bundled with it.
// A module that names something has the build carry the part itself: see
// `runtimeLinks` in the plugin. So nobody tells the build which parts a
// page needs.

export type RuntimePart = 'observe' | 'collections' | 'frozen' | 'silent' | 'methods' | 'keys'
/** A part, or `changes`: a method that changes an array is named, and not only one that searches it. */
export type Need = RuntimePart | 'changes'

/** What the runtime exports to have each part answer. */
export const PART_LINKS: Record<RuntimePart, string> = {
  observe: 'linkObserve',
  collections: 'linkHeld',
  frozen: 'linkClosed',
  silent: 'linkSilent',
  methods: 'linkMethods',
  keys: 'linkKeys',
}
export const PARTS = Object.keys(PART_LINKS) as RuntimePart[]

/** A Map, a Set or a Date is made. */
const MADE = /\b(?:new|extends)\s+(?:Map|Set|Date)\b|\bMap\.groupBy\b/
// One is given by the browser: the date of an input or of a file, and a copy of a value.
const GIVEN = /\bvalueAsDate\b|\blastModifiedDate\b|\bstructuredClone\b/
/** An object is frozen, sealed or made to take no new key. */
const CLOSED = /\b(?:freeze|seal|preventExtensions)\b/
const DEFINED = /\bdefinePropert(?:y|ies)\b/g
// A key is defined on what is no object of a store: the exports of an
// old-style module, and the name a bundler keeps the function under for the
// exports and the class fields it writes out itself.
const DEFINED_OWN = /\bdefineProperty\s*\(\s*(?:module\.)?exports\b|\b__defProp\w*\s*=\s*Object\.defineProperty\b/g
const SEARCHES = /\b(?:indexOf|lastIndexOf|includes)\b/
const CHANGES = /\b(?:push|pop|shift|unshift|splice|sort|reverse)\b/
const KEYS = /\b(?:delete|deleteProperty|getOwnPropertyDescriptors?|hasOwn(?:Property)?|propertyIsEnumerable)\b/

/**
 * What the text of one module names. `source`: the text is as the
 * application wrote it, and not what a compiler or a bundler made of it.
 * Only then is a Map, a Set or a Date followed to where it goes.
 */
export function namedIn(code: string, source?: boolean): Need[] {
  const named: Need[] = []
  if (/\bobserve\b/.test(code)) named.push('observe')
  if (GIVEN.test(code) || (MADE.test(code) && (!source || keepsCollection(code)))) named.push('collections')
  if (CLOSED.test(code) || (code.match(DEFINED)?.length ?? 0) > (code.match(DEFINED_OWN)?.length ?? 0)) {
    named.push('frozen')
  }
  if (/\bsilent\b/.test(code)) named.push('silent')
  const changes = CHANGES.test(code)
  if (changes || SEARCHES.test(code)) named.push('methods')
  if (changes) named.push('changes')
  if (KEYS.test(code)) named.push('keys')
  return named
}

const JS_FILE = /\.[cm]?[jt]sx?$/
/** A module script that is written in a page: the build takes what is in the tag as a module. */
const PAGE_MODULE = /[?&]html-proxy\b/

/** True for a module that is read: a script file, or a module script of a page. */
export function isCode(id: string): boolean {
  return JS_FILE.test(id.split('?')[0]) || PAGE_MODULE.test(id)
}

const STATEMENT =
  /(?:^|[;}\n])\s*(?:import\s*(?:[\w$*{]|['"])|import\s*\.\s*meta\b|export\s*(?:[*{]|(?:default|const|let|var|function|class|async)\b))/

/**
 * True for a module that has `import` or `export` statements, and so can be
 * given one more. Any other is an old-style module: an import in it would
 * have the bundler wrap every module it reaches, the runtime among them. It
 * is read where it is imported instead: see `oldStyleReader`.
 */
export function takesImports(code: string, id: string): boolean {
  const file = id.split('?')[0]
  if (PAGE_MODULE.test(id) || /\.m[jt]s$/.test(file)) return true
  return !/\.c[jt]s$/.test(file) && STATEMENT.test(code)
}

/** What a module imports, exports from and asks for with `import()`. */
const SPECIFIER = /\b(?:from|import)\s*\(?\s*(['"])([^'"\n]+)\1/g
const REQUIRED = /\brequire\(\s*(['"])([^'"\n]+)\1\s*\)/g
/** The runtime itself, a module a plugin makes up, and what is no file of this machine. */
const NOT_READ = /^(?:@geajs\/|virtual:|node:|data:|https?:|\/\/|\0)/
/** A file that can be an old-style module. */
const OLD_STYLE_FILE = /\.(?:c?js|cts)$/
/** The folder of the package a file is in: where a package is looked for from. */
const PACKAGE_DIR = /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)/

export interface Resolver {
  resolve?: (source: string, importer?: string) => Promise<{ id: string; external?: unknown } | null>
  addWatchFile?: (file: string) => void
}

/**
 * Reads the old-style modules of a build from where they are imported, and
 * gives what they name: `imported(ctx, code, id)`, for the module `code`
 * that takes imports.
 */
export function oldStyleReader() {
  // false: no old-style module. null: nothing that can be read.
  const texts = new Map<string, string | false | null>()
  const closures = new Map<string, Need[]>()
  const resolved = new Map<string, Promise<string | null>>()

  const oldStyle = (file: string): string | false | null => {
    let text = texts.get(file)
    if (text !== undefined) return text
    text = null
    try {
      if (!OLD_STYLE_FILE.test(file)) text = false
      else if (isAbsolute(file) && statSync(file).isFile()) {
        const read = readFileSync(file, 'utf8')
        text = takesImports(read, file) ? false : read
      }
    } catch {
      // Not a file of this machine: nothing to read.
    }
    texts.set(file, text)
    return text
  }

  /** What `file` and every old-style module it requires name. */
  const closure = (ctx: Resolver, file: string): Need[] => {
    const known = closures.get(file)
    if (known) return known
    const named = new Set<Need>()
    const seen = new Set([file])
    const queue = [file]
    while (queue.length) {
      const at = queue.pop()!
      const text = oldStyle(at)
      if (!text) continue
      ctx.addWatchFile?.(at)
      for (const need of namedIn(text)) named.add(need)
      let require: NodeJS.Require | undefined
      for (const [, , specifier] of text.matchAll(REQUIRED)) {
        try {
          require ??= createRequire(at)
          const next = require.resolve(specifier)
          if (!seen.has(next)) {
            seen.add(next)
            queue.push(next)
          }
        } catch {
          // A module of the platform, or one that is not installed.
        }
      }
    }
    const all = [...named]
    closures.set(file, all)
    return all
  }

  /** A file beside the importer, as an import without an extension finds it. */
  const beside = (base: string): string | null => {
    for (const file of [base, base + '.js', base + '.cjs', resolve(base, 'index.js')]) {
      try {
        if (OLD_STYLE_FILE.test(file) && existsSync(file) && statSync(file).isFile()) return file
      } catch {
        // Not there.
      }
    }
    return null
  }

  /** The file `specifier` is found in from the module `id`. */
  const find = (ctx: Resolver, specifier: string, id: string): Promise<string | null> | string | null => {
    const file = id.split('?')[0]
    if (specifier[0] === '.') return isAbsolute(file) ? beside(resolve(dirname(file), specifier)) : null
    if (!ctx.resolve) return null
    const key = specifier + '\0' + (PACKAGE_DIR.exec(file)?.[1] ?? dirname(file))
    let found = resolved.get(key)
    if (!found) {
      found = ctx.resolve(specifier, id).then(
        (to) => (to && !to.external ? to.id.split('?')[0] : null),
        () => null,
      )
      resolved.set(key, found)
    }
    return found
  }

  return function imported(ctx: Resolver, code: string, id: string): Need[] | Promise<Need[]> {
    const named = new Set<Need>()
    const waits: Promise<void>[] = []
    const take = (file: string | null): void => {
      if (file && oldStyle(file)) for (const need of closure(ctx, file)) named.add(need)
    }
    for (const [, , specifier] of code.matchAll(SPECIFIER)) {
      if (NOT_READ.test(specifier)) continue
      const found = find(ctx, specifier, id)
      if (found instanceof Promise) waits.push(found.then(take))
      else take(found)
    }
    return waits.length ? Promise.all(waits).then(() => [...named]) : [...named]
  }
}
