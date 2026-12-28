import type { Plugin, ResolvedConfig } from 'vite'
import { parseModule } from './parse/parser.ts'
import { transform } from './pipeline.ts'
import { transformCompiledStoreModule } from './closure-codegen/transform/transform-store.ts'
import { listStoreFieldOf } from './closure-codegen/transform/list-store-imports.ts'
import { transformDottedObserveCalls } from './closure-codegen/transform/transform-observe-paths.ts'
import { transformStaticRootMount } from './closure-codegen/transform/transform-static-root-mount.ts'
import { minifyGeaSymbolForKeys } from './symbol-key-minify.ts'
import { keepsCollection } from './keeps-collection.ts'
import { createHash } from 'node:crypto'
import { dirname, posix, relative, resolve, sep } from 'node:path'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { GeaIrBundleV1, GeaIrComponent, GeaIrModule, GeaIrStore } from './closure-codegen/ir.ts'
import {
  COMPILER_RUNTIME_ID,
  HMR_RUNTIME_ID,
  HMR_RUNTIME_SOURCE,
  RECONCILE_ID,
  RECONCILE_SOURCE,
  RESOLVED_COMPILER_RUNTIME_ID,
  RESOLVED_HMR_RUNTIME_ID,
  RESOLVED_RECONCILE_ID,
  RESOLVED_STORE_REGISTRY_ID,
  STORE_REGISTRY_ID,
} from './virtual-modules.ts'

const pluginDir = dirname(fileURLToPath(import.meta.url))
const CORE_COMPILER_RUNTIME = '@geajs/core/compiler-runtime'

function hasSSREnvironment(ctx: object): boolean {
  if (!('environment' in ctx)) return false
  const env = ctx.environment
  return typeof env === 'object' && env !== null && 'name' in env && env.name === 'ssr'
}

function shouldMinifyGeaSymbolsForBuild(config: ResolvedConfig): boolean {
  const build = config.build
  if (!build || config.command !== 'build' || build.ssr) return false

  const lib = build.lib
  if (!lib) return true

  const formats = lib.formats ?? []
  return formats.length > 0 && formats.every((format) => format === 'iife' || format === 'umd')
}

export interface GeaPluginOptions {
  ir?: {
    enabled: boolean
    outFile?: string
  }
  /**
   * Parts of the runtime that a build carries only where a module the plugin
   * compiles names what the part is for:
   *
   * - `observe`: `store.observe(path, handler)` on a compiled store.
   * - `collections`: a `Map`, a `Set` or a `Date` in a store. One that a
   *   module makes and uses up where it stands, as `new Date().toISOString()`
   *   or a local that is only read, does not count.
   * - `frozen`: an object in a store that is frozen or sealed, or that has a
   *   key defined with `Object.defineProperty`.
   * - `silent`: `store.silent(fn)`.
   * - `methods`: a method that changes an array or searches it, called on
   *   an array in a store: `push`, `pop`, `shift`, `unshift`, `splice`,
   *   `sort`, `reverse`, `indexOf`, `lastIndexOf`, `includes`. A module that
   *   imports a package has the build carry it as well, since the package
   *   can call one on what it is given.
   * - `keys`: `delete` of a key of an object in a store, and a question
   *   about one key of it by itself: `Object.hasOwn`, `hasOwnProperty`,
   *   `Object.getOwnPropertyDescriptor`. A module that imports a package
   *   has the build carry it as well.
   *
   * Name a part here when the page needs it and only code the plugin does
   * not compile says so: a dependency that hands the application a `Map`, a
   * script loaded apart from the bundle that calls `observe`. A page that
   * needs a part it does not have throws an error that names the part.
   * `'all'` carries every part. It also keeps what a build leaves out when
   * no module of the build uses it, such as the call of `onAfterRender()`
   * where no component has one: name it when code that is built apart from
   * the bundle uses the components or the stores of the bundle.
   */
  runtime?: RuntimePart[] | 'all'
}

export type RuntimePart = 'observe' | 'collections' | 'frozen' | 'silent' | 'methods' | 'keys'

// What a module names when the page can need a part, and what the runtime
// exports to have the part answer. A module that names a Map, a Set or a Date
// is then read: see `keepsCollection`.
const RUNTIME_PARTS: Record<RuntimePart, [named: RegExp, link: string]> = {
  observe: [/\bobserve\b/, 'linkObserve'],
  collections: [/\b(?:new|extends)\s+(?:Map|Set|Date)\b|\bMap\.groupBy\b|\bstructuredClone\b/, 'linkHeld'],
  frozen: [/\b(?:freeze|seal|preventExtensions|definePropert(?:y|ies))\b/, 'linkClosed'],
  silent: [/\bsilent\b/, 'linkSilent'],
  methods: [
    // One of the methods by name, or an import of a package other than the runtime.
    /\b(?:push|pop|shift|unshift|splice|sort|reverse|indexOf|lastIndexOf|includes)\b|\b(?:from|import)\s*\(?\s*['"](?!@geajs\/core\b)[^./'"]/,
    'linkMethods',
  ],
  keys: [
    // The same: by name, or a package.
    /\b(?:delete|deleteProperty|getOwnPropertyDescriptors?|hasOwn(?:Property)?|propertyIsEnumerable)\b|\b(?:from|import)\s*\(?\s*['"](?!@geajs\/core\b)[^./'"]/,
    'linkKeys',
  ],
}

// What the runtime asks the build: see `page` in the runtime. Each name
// stands where the runtime does something that only a part of it needs, and
// the answer is whether the build carries that part: whether what is left of
// the modules of the build, in any of its chunks, has what `carried` finds.
//
// The runtime's own files are minified when the package is published, and a
// build can lower their syntax, so a part is found by what both leave as it
// is: the name of a property that is assigned, a text, a regular expression.
// What an application wrote can match as well, and then the question stays
// in the build, which is what every build had before.
const BUILD_FLAGS: [name: string, carried: RegExp][] = [
  // `watch`, the handlers an application passed to `observe`.
  ['__GEA_OBSERVE__', /\.waits\s*=[^=]/],
  // `held-objects`.
  ['__GEA_HELD__', /\.reports\s*=[^=]/],
  // `closed`.
  ['__GEA_CLOSED__', /\.given\s*=[^=]/],
  // `silent`.
  ['__GEA_SILENT__', /\.hushed\s*=[^=]/],
  // `array-methods`: what runs a method that changes an array.
  ['__GEA_METHODS__', /\(sort\|reverse\)\$/],
  // The `Store` class, and a store that tells of an array assigned to its own field.
  ['__GEA_STORE_CLASS__', /\bsuper\(2\)/],
  ['__GEA_ARRAY_STORES__', /\bsuper\(3\)/],
  // `field-rows`.
  ['__GEA_FIELD_ROWS__', /\.born\s*=[^=]/],
  // `rowClickHandler`, and the attribute the compiler writes for it.
  ['__GEA_ROW_CLICKS__', /data-gea-click/],
  // `after-render`: a component has an `onAfterRender` of its own. A method
  // or a function of that name that is not the empty hook of a base class,
  // an assignment to the name, a key of that name, or the name as a string.
  // A call (`x.onAfterRender()`) and a comparison of two hooks are neither.
  [
    '__GEA_AFTER_RENDER__',
    /(?<![.\w$])onAfterRender\s*\((?!\s*\)\s*\{\s*\})|\bonAfterRender\s*(?:=(?!=)|:)|['"]onAfterRender['"]/,
  ],
  // `ssr`: the traps of a server that renders pages.
  ['__GEA_SSR__', /\.rootTraps\s*=[^=]/],
  // `slots`: the page has more of the store runtime than list stores.
  ['__GEA_SLOTS__', /\.wrote\s*=[^=]/],
  // Someone hears what a list store writes: the rest of the store runtime,
  // or another list store. Answered below, by how many list stores there are.
  ['__GEA_TOLD__', /\.wrote\s*=[^=]/],
]
// What each list store the compiler writes out has once: see `__reorder` in `transform-store`.
const LIST_STORE = /type:\s*["'`]reorder["'`]/g

interface RenderedChunks {
  [fileName: string]: {
    imports?: string[]
    dynamicImports?: string[]
    modules?: Record<string, { code?: string | null; renderedLength?: number }>
  }
}
// The runtime as a module the build leaves outside: what it carries is not known here.
const RUNTIME_OUTSIDE = /^@geajs\/core(?:\/|$)/

// A module that names what a part is for has the runtime carry the part
// before anything else in the module runs. It stays on the first line: no
// line moves.
function runtimeLinks(parts: RuntimePart[]): string {
  const names = parts.map((part) => RUNTIME_PARTS[part][1])
  return (
    `import { ${names.map((name) => `${name} as __gea_${name}`).join(', ')} } from ${JSON.stringify(COMPILER_RUNTIME_ID)};` +
    names.map((name) => `__gea_${name}();`).join('')
  )
}
// The runtime's own files, where the plugin is run on them in this
// repository: they name `observe` to define it.
const CORE_SOURCE_DIR = resolve(pluginDir, '../../gea/src') + sep
// The runtime's own modules, wherever a build takes them from.
const CORE_MODULE = /[\\/](?:@geajs[\\/]core|packages[\\/]gea)[\\/]|^\0/

type Transformed = { code: string; map?: unknown } | null | undefined

export function geaPlugin(options: GeaPluginOptions = {}): Plugin {
  const envIrOutFile = process.env.GEA_IR_OUT || process.env.GEA_IR_FILE
  const irOptions = options.ir ?? (envIrOutFile ? { enabled: true, outFile: envIrOutFile } : undefined)
  const storeModules = new Set<string>()
  const componentModules = new Set<string>()
  let isServeCommand = false
  let shouldMinifyGeaSymbolKeys = false
  // The answers to `BUILD_FLAGS` for the build that is being written out.
  // What the build carries, once its chunks are known: `false` where that cannot be told.
  let buildFlags: Record<string, boolean> | false | undefined
  // A module of this build is a list store, or names what one registers with.
  let listStoreSeen = false
  let resolvedConfig: ResolvedConfig | null = null
  const irModules = new Map<string, GeaIrModule>()
  const irComponents = new Map<string, GeaIrComponent>()
  const irStores = new Map<string, GeaIrStore>()
  const hostCapabilities = new Set<string>()
  const staticModuleShapes = new Map<string, StaticModuleShape>()
  const classModules = new Map<string, { source: string; ast: ReturnType<typeof parseModule> }>()
  // Maps absolute file path → { className, hasDefaultExport }
  const storeRegistry = new Map<string, { className: string; hasDefaultExport: boolean }>()

  const resolveImportPath = (importer: string, source: string): string | null => {
    const base = resolve(dirname(importer), source)
    const candidates = [
      base,
      `${base}.js`,
      `${base}.jsx`,
      `${base}.ts`,
      `${base}.tsx`,
      resolve(base, 'index.js'),
      resolve(base, 'index.jsx'),
      resolve(base, 'index.ts'),
      resolve(base, 'index.tsx'),
    ]

    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate
    }

    return null
  }

  const extractStoreClassName = (source: string): string | null => {
    const match = source.match(/class\s+(\w+)\s+extends\s+Store\b/)
    return match ? match[1] : null
  }

  const isStoreModule = (filePath: string): boolean => {
    if (storeModules.has(filePath)) return true
    if (!existsSync(filePath)) return false
    try {
      const source = readFileSync(filePath, 'utf8')
      if (source.includes('extends Store') || source.includes('new Store(')) {
        storeModules.add(filePath)
        const className = extractStoreClassName(source)
        if (className) {
          const hasDefaultExport = /export\s+default\s+new\s+\w+/.test(source) || /export\s+default\s+\w+/.test(source)
          storeRegistry.set(filePath, { className, hasDefaultExport })
        }
        return true
      }
      if (
        /from\s+['"]@geajs\/core(?:\/[^'"]*)?['"]/.test(source) &&
        (/createRouter\b/.test(source) || /new\s+Router\b/.test(source))
      ) {
        storeModules.add(filePath)
        return true
      }
      return false
    } catch {
      return false
    }
  }

  const looksLikeGeaFunctionalComponentSource = (source: string): boolean => {
    if (!source.includes('<') || !source.includes('>')) return false
    if (/export\s+default\s+async\s+function\b/.test(source)) return true
    if (/export\s+default\s+function\b/.test(source)) return true
    if (/export\s+default\s*\([^)]*\)\s*=>\s*/.test(source)) return true
    return false
  }

  const isComponentModule = (filePath: string): boolean => {
    if (componentModules.has(filePath)) return true
    if (!existsSync(filePath)) return false
    try {
      const source = readFileSync(filePath, 'utf8')
      if (source.includes('extends Component')) {
        componentModules.add(filePath)
        return true
      }
      if (looksLikeGeaFunctionalComponentSource(source)) {
        componentModules.add(filePath)
        return true
      }
      return false
    } catch {
      return false
    }
  }

  const isClassComponentModule = (filePath: string): boolean => {
    if (!existsSync(filePath)) return false
    try {
      const source = readFileSync(filePath, 'utf8')
      if (!source.includes('<') || !source.includes('>')) return false
      return /\bclass\s+\w+\s+extends\s+Component\b/.test(source)
    } catch {
      return false
    }
  }

  const isFunctionComponentModule = (filePath: string): boolean => {
    if (!existsSync(filePath)) return false
    try {
      const source = readFileSync(filePath, 'utf8')
      if (!source.includes('<') || !source.includes('>')) return false
      return /export\s+default\s+function\b/.test(source) || /export\s+default\s*\([^)]*\)\s*=>\s*/.test(source)
    } catch {
      return false
    }
  }

  const generateStoreRegistrySource = (): string => {
    const imports: string[] = []
    const entries: string[] = []
    let idx = 0
    for (const [filePath, { className, hasDefaultExport }] of storeRegistry) {
      if (!hasDefaultExport) continue
      const alias = `__s${idx++}`
      imports.push(`import ${alias} from '${filePath}'`)
      entries.push(`  "${className}": ${alias}`)
    }
    if (imports.length === 0) {
      return 'export default {}'
    }
    return `${imports.join('\n')}\nexport default {\n${entries.join(',\n')}\n}`
  }

  const envPath = existsSync(resolve(pluginDir, 'gea-env.d.ts'))
    ? resolve(pluginDir, 'gea-env.d.ts')
    : resolve(pluginDir, '..', 'gea-env.d.ts')

  return {
    name: 'gea-plugin',
    enforce: 'pre',
    configResolved(config: ResolvedConfig) {
      resolvedConfig = config
      isServeCommand = config.command === 'serve'
      shouldMinifyGeaSymbolKeys = shouldMinifyGeaSymbolsForBuild(config)
    },
    config(config) {
      if (!existsSync(envPath)) return
      const projectRoot = resolve(config.root || process.cwd())
      const tsconfigPath = resolve(projectRoot, 'tsconfig.json')
      if (!existsSync(tsconfigPath)) return
      const envRelative = relative(projectRoot, envPath).replace(/\\/g, '/')
      if (envRelative.startsWith('/') || !envRelative) return
      try {
        const tsconfig = JSON.parse(readFileSync(tsconfigPath, 'utf8'))
        const include = (tsconfig.include as string[] | undefined) || []
        if (include.some((p: string) => p.includes('gea-env.d.ts'))) return
        tsconfig.include = [...include, envRelative]
        writeFileSync(tsconfigPath, JSON.stringify(tsconfig, null, 2))
      } catch {
        /* ignore */
      }
    },
    resolveId(id, importer) {
      if (id === COMPILER_RUNTIME_ID) {
        // A library that leaves @geajs/core to the application leaves the
        // runtime to it as well, and imports it by name. What a binding
        // reads is noted by the one runtime the stores and components of the
        // page are made by: a copy inside the library would follow nothing
        // they do.
        if (typeof this?.resolve !== 'function') return RESOLVED_COMPILER_RUNTIME_ID
        return this.resolve(CORE_COMPILER_RUNTIME, importer, { skipSelf: true }).then(
          (runtime) => (runtime?.external ? runtime : RESOLVED_COMPILER_RUNTIME_ID),
          () => RESOLVED_COMPILER_RUNTIME_ID,
        )
      }
      if (id === RECONCILE_ID) return RESOLVED_RECONCILE_ID
      if (id === HMR_RUNTIME_ID) return RESOLVED_HMR_RUNTIME_ID
      if (id === STORE_REGISTRY_ID) return RESOLVED_STORE_REGISTRY_ID
    },
    async load(id) {
      if (id === RESOLVED_COMPILER_RUNTIME_ID) {
        // Resolve core's own `./compiler-runtime` export the way the app's
        // `@geajs/core` import is resolved: package exports, aliases, pnpm's
        // layout and dev pre-bundling all apply, so both share one module graph.
        // `id` as importer makes externals match the `export *` emitted here,
        // which re-imports by specifier so Vite serves the pre-bundled copy.
        // Vite throws rather than returning null when core's exports omit
        // `./compiler-runtime` (a fork or custom build), so fall through too.
        let resolveError: unknown
        const runtime = await this.resolve(CORE_COMPILER_RUNTIME, id, { skipSelf: true }).catch((error) => {
          resolveError = error
          return null
        })
        if (runtime && !runtime.external) return compilerRuntimeSource(runtime.id, CORE_COMPILER_RUNTIME)

        // Unresolvable (core's own build, no such export): inline the runtime
        // file next to core or the plugin. A library that leaves @geajs/core
        // to the application does not come here: see `resolveId`.
        const resolvedCore = await this.resolve('@geajs/core', undefined, { skipSelf: true })
        const fromCoreEntry = resolvedCore?.id ? compilerRuntimePathFromCoreEntry(resolvedCore.id) : null
        const candidates = [
          fromCoreEntry,
          resolve(pluginDir, '../../gea/src/compiler-runtime.ts'),
          resolve(pluginDir, '../../gea/dist/compiler-runtime.mjs'),
          resolve(pluginDir, '../../core/dist/compiler-runtime.mjs'),
        ].filter((candidate): candidate is string => !!candidate)
        for (const candidate of candidates) {
          if (existsSync(candidate)) return compilerRuntimeSource(candidate)
        }
        throw new Error('[gea-plugin] Could not resolve @geajs/core compiler runtime', { cause: resolveError })
      }
      if (id === RESOLVED_RECONCILE_ID) return RECONCILE_SOURCE
      if (id === RESOLVED_HMR_RUNTIME_ID) return HMR_RUNTIME_SOURCE
      if (id === RESOLVED_STORE_REGISTRY_ID) return generateStoreRegistrySource()
    },
    transform(code, id) {
      const isSSR = hasSSREnvironment(this)
      const cleanId = id.split('?')[0]
      // A package that was compiled before it was published can have a list store.
      if (!listStoreSeen && /\blistStores\b/.test(code) && !CORE_MODULE.test(cleanId)) listStoreSeen = true
      if (!cleanId.match(/\.(js|jsx|ts|tsx)$/) || cleanId.includes('node_modules')) return null
      // The parts of the runtime this module has the build carry.
      const asked = (part: RuntimePart): boolean =>
        options.runtime === 'all' ||
        !!options.runtime?.includes(part) ||
        // Code the compiler writes out for the embedded target calls `observe` itself.
        (part === 'observe' && !!irOptions?.enabled)
      const parts: RuntimePart[] =
        // Not a module that a bundler or another plugin made up, nor the runtime's own.
        /^\s*(?:import|export)\b/m.test(code) && !id.startsWith('\0') && !cleanId.startsWith(CORE_SOURCE_DIR)
          ? (Object.keys(RUNTIME_PARTS) as RuntimePart[]).filter(
              (part) =>
                asked(part) || (RUNTIME_PARTS[part][0].test(code) && (part !== 'collections' || keepsCollection(code))),
            )
          : []
      let links = parts.length ? runtimeLinks(parts) : ''
      const link = <T extends Transformed>(out: T): T | { code: string; map: null } => {
        if (!links) return out
        if (!out) return { code: links + code, map: null }
        return { ...out, code: links + out.code }
      }
      let transformedCode = code
      let changed = false
      if (irOptions?.enabled) {
        recordHostCapabilities(code)
        staticModuleShapes.set(cleanId, collectStaticModuleShape(code))
      }

      // Register stores (must happen before pipeline for cross-file tracking)
      if (code.includes('extends Store') || code.includes('new Store(')) {
        storeModules.add(cleanId)
        const storeClassName = extractStoreClassName(code)
        if (storeClassName) {
          const hasDefaultExport = /export\s+default\s+new\s+\w+/.test(code) || /export\s+default\s+\w+/.test(code)
          storeRegistry.set(cleanId, { className: storeClassName, hasDefaultExport })
        }
      }

      if (/\bclass\s+Component\s+extends\s+Store\b/.test(code)) return null

      if (!isSSR) {
        const observeResult = transformDottedObserveCalls(transformedCode)
        if (observeResult?.changed) {
          transformedCode = observeResult.code
          changed = true
        }

        const storeResult = transformCompiledStoreModule(
          transformedCode,
          cleanId,
          resolveImportPath,
          !!irOptions?.enabled,
        )
        for (const storeIr of storeResult?.irs ?? (storeResult?.ir ? [storeResult.ir] : [])) {
          recordStoreIr(cleanId, storeIr)
        }
        if (storeResult?.listStore) listStoreSeen = true
        if (storeResult?.changed) {
          // A store-only module is done. A MIXED module (maps' index.device.tsx
          // declares its stores next to the component and the top-level
          // `mount(...)` call) must continue through the root-mount and
          // component passes on the store-transformed code, or the component
          // loses its IR (no mounted renderer) and the mount stays dynamic.
          const mixedModule = /\bextends\s+(Component|ReactiveComponent)\b|\bmount\s*\(/.test(storeResult.code)
          if (!mixedModule) {
            // A list store changes its array itself: its methods are no calls on a value of the stores.
            if (storeResult.listStore) {
              const rest = parts.filter((part) => part !== 'methods' || asked(part))
              links = rest.length ? runtimeLinks(rest) : ''
            }
            return link({ code: storeResult.code, map: null })
          }
          transformedCode = storeResult.code
          changed = true
        }

        // Inlining removes the mounted instance that component HMR patches.
        // Keep the component boundary in dev; retain this optimization for builds.
        const rootMountResult = isServeCommand
          ? null
          : transformStaticRootMount(transformedCode, cleanId, resolveImportPath, !irOptions?.enabled)
        if (rootMountResult?.changed) {
          for (const file of rootMountResult.watchFiles ?? []) this.addWatchFile?.(file)
          return link({ code: rootMountResult.code, map: null })
        }
      }

      const result = transform({
        sourceFile: cleanId,
        code: transformedCode,
        isServe: isServeCommand,
        isSSR,
        // IR build (GEA_IR_OUT / options.ir) == the embedded/native geatsc
        // backend; lets emit paths pick embedded-specific forms (e.g. the
        // keyed-list observer re-resolving the payload-less hub field).
        embedded: !!irOptions?.enabled,
        hmrImportSource: HMR_RUNTIME_ID,
        isStoreModule,
        isComponentModule,
        isClassComponentModule,
        isFunctionComponentModule,
        resolveImportPath: (importer, source) => resolveImportPath(importer, source),
        resolveClassModule: (importer, source) => {
          const file = resolveImportPath(importer, source)
          if (!file) return
          this.addWatchFile?.(file)
          try {
            const text = readFileSync(file, 'utf8')
            const cached = classModules.get(file)
            if (cached?.source === text) return { file, ast: cached.ast }
            const ast = parseModule(text)
            classModules.set(file, { source: text, ast })
            return { file, ast }
          } catch {
            // Virtual or non-JS bases cannot be statically inspected.
            return
          }
        },
        listStoreField: (importer, source) => {
          // As a store module is written out above: not at all on a server.
          if (isSSR || !source.startsWith('.')) return
          const file = resolveImportPath(importer, source)
          if (!file) return
          this.addWatchFile?.(file)
          return listStoreFieldOf(file, resolveImportPath, !!irOptions?.enabled)
        },
        registerStoreModule: (fp) => storeModules.add(fp),
        registerComponentModule: (fp) => componentModules.add(fp),
      })
      if (result) {
        if (result.ir) recordComponentIr(cleanId, result.ir)
        // A ReactiveComponent's compiled class must survive into the final
        // bundle: parents mount it as `make_shared<Class>()`, so the geatsc
        // C++ backend needs the class definition in the bundle text. Once the
        // lean transform splices template() out, the class is dead JS to
        // rollup (the IR renderer does the mounting; the `void <Child>;`
        // keep-alives are provably pure) — without this it gets tree-shaken
        // and the typed mount call references a class that no longer exists.
        if (result.ir?.components.some((component) => component.reactiveState)) {
          return link({ code: result.code, map: result.map ?? null, moduleSideEffects: 'no-treeshake' })
        }
        return link(result)
      }

      // For non-component files (like router.ts) that import from component
      // modules, inject HMR dep-accept so updates don't propagate further
      // and cause circular dependency TDZ errors.
      if (isServeCommand && !isSSR) {
        const componentDeps = findComponentDeps(transformedCode, cleanId)
        if (componentDeps.length > 0) {
          const accepts = componentDeps.map((dep) => `  import.meta.hot.accept('${dep}', () => {});`).join('\n')
          return link({
            code: transformedCode + `\nif (import.meta.hot) {\n${accepts}\n}\n`,
            map: null,
          })
        }
      }

      if (changed) return link({ code: transformedCode, map: null })

      return link(null)
    },
    renderStart() {
      buildFlags = undefined
    },
    renderChunk(code, _chunk, _options, meta?: { chunks?: RenderedChunks }) {
      if (!shouldMinifyGeaSymbolKeys) return null
      let next = minifyGeaSymbolForKeys(code)
      // Every module of the build was seen by now: see `page` in the runtime.
      if (!irOptions?.enabled) {
        next = next.replace(/\b__GEA_LIST_STORES__\b/g, listStoreSeen ? '1' : '0')
        // The other names go by what is left of the build, over all of its
        // chunks. A bundler that does not show them leaves the names as they
        // are: the page asks then, as it does where nothing builds it.
        if (/\b__GEA_[A-Z_]+__\b/.test(next) && meta?.chunks) {
          if (buildFlags === undefined) {
            const flags: Record<string, boolean> = {}
            let listStores = 0
            // `runtime: 'all'`: a page that code built apart from it uses as well asks for itself.
            let known = options.runtime !== 'all'
            for (const chunk of Object.values(meta.chunks)) {
              // A library that leaves the runtime to the application that uses it.
              if ([...(chunk.imports ?? []), ...(chunk.dynamicImports ?? [])].some((id) => RUNTIME_OUTSIDE.test(id)))
                known = false
              for (const module of Object.values(chunk.modules ?? {})) {
                const rendered = module.code
                if (rendered == null) {
                  // Nothing of the module is left, or the bundler does not show what is.
                  if (module.renderedLength !== 0) known = false
                  continue
                }
                for (const [name, carried] of BUILD_FLAGS) flags[name] ||= carried.test(rendered)
                listStores += rendered.match(LIST_STORE)?.length ?? 0
              }
            }
            flags.__GEA_TOLD__ ||= listStores > 1
            buildFlags = known && flags
          }
          if (buildFlags) {
            for (const [name] of BUILD_FLAGS) {
              next = next.replace(new RegExp(`\\b${name}\\b`, 'g'), buildFlags[name] ? '1' : '0')
            }
          }
        }
      }
      return next === code ? null : { code: next, map: null }
    },
    async generateBundle(_options, bundle) {
      if (!irOptions?.enabled) return
      const renderedIds = renderedModuleIds(bundle)
      const modules = Array.from(irModules.values()).filter((module) => {
        if (!renderedIds) return true
        return renderedIds.has(cleanRollupModuleId(module.id)) || renderedIds.has(cleanRollupModuleId(module.file))
      })
      const componentIds = new Set(modules.flatMap((module) => module.components))
      const storeIds = new Set(modules.flatMap((module) => module.stores))
      // A lean ReactiveComponent's compiled class drops its template() method
      // (the template lives only in the IR), so the emitted JS no longer
      // references the child components that template mounts — rollup
      // tree-shakes their modules, and the rendered-module filter above would
      // then drop those children from the IR even though the embedded backend
      // still mounts them from the parent's template. Close componentIds over
      // mount-slot references so IR-live children survive tree-shaking.
      const moduleById = new Map(Array.from(irModules.values()).map((module) => [module.id, module]))
      const pending = Array.from(componentIds)
      while (pending.length > 0) {
        const component = irComponents.get(pending.pop()!)
        if (!component) continue
        for (const tag of collectMountTags(component.template.slots)) {
          for (const candidate of irComponents.values()) {
            if (candidate.exportName !== tag || componentIds.has(candidate.id)) continue
            componentIds.add(candidate.id)
            pending.push(candidate.id)
            const candidateModule = moduleById.get(candidate.module)
            if (candidateModule && !modules.includes(candidateModule)) modules.push(candidateModule)
          }
        }
      }
      const liveComponents = Array.from(irComponents.values()).filter((component) => componentIds.has(component.id))
      const logicalRoutes = await collectLogicalModuleRoutes({
        entries: entryFacadeModuleIds(bundle),
        root: resolvedConfig?.root,
        moduleShapes: staticModuleShapes,
        resolveModule: async (specifier, importer) => {
          const resolved = await this.resolve(specifier, importer, { skipSelf: true })
          return resolved && !resolved.external ? cleanRollupModuleId(resolved.id) : null
        },
      })
      const components = liveComponents.map((component) =>
        attachRootRendererAuthority(component, logicalRoutes, staticModuleShapes),
      )
      const irBundle: GeaIrBundleV1 = {
        schema: 'gea-ir',
        version: 1,
        entry: geaIrEntryFromBundle(bundle) ?? geaIrConfiguredEntry(resolvedConfig),
        modules,
        components,
        stores: Array.from(irStores.values()).filter((store) => storeIds.has(store.id)),
        hostCapabilities: Array.from(hostCapabilities).sort(),
      }
      const source = JSON.stringify(irBundle, null, 2)
      const outFile = irOptions.outFile ?? 'gea-ir.json'
      if (outFile.startsWith('/') || /^[A-Za-z]:[\\/]/.test(outFile)) {
        mkdirSync(dirname(outFile), { recursive: true })
        writeFileSync(outFile, source)
      } else {
        this.emitFile({ type: 'asset', fileName: outFile, source })
      }
    },
  }

  // Component tags mounted anywhere in a template's slots — including templates
  // nested in slot payloads (conditional consequent/alternate, keyed-list row
  // templates, forwarded children). Payload `attrs`/`children` hold raw Babel
  // AST at this point; recursion only follows template-shaped objects (a
  // `slots` array) so the walk never descends into the AST.
  function collectMountTags(slots: unknown, tags = new Set<string>(), depth = 0): Set<string> {
    if (depth > 8 || !Array.isArray(slots)) return tags
    for (const slot of slots) {
      if (!slot || typeof slot !== 'object') continue
      const { kind, payload } = slot as { kind?: unknown; payload?: unknown }
      if (!payload || typeof payload !== 'object') continue
      const record = payload as Record<string, unknown>
      if (kind === 'mount' && typeof record.tag === 'string') tags.add(record.tag)
      for (const key of Object.keys(record)) {
        if (key === 'attrs' || key === 'children') continue
        const value = record[key]
        if (value && typeof value === 'object' && Array.isArray((value as { slots?: unknown }).slots)) {
          collectMountTags((value as { slots: unknown }).slots, tags, depth + 1)
        }
      }
    }
    return tags
  }

  function recordComponentIr(moduleId: string, ir: { module: GeaIrModule; components: GeaIrComponent[] }): void {
    const existing = irModules.get(moduleId) ?? { id: moduleId, file: moduleId, components: [], stores: [] }
    const componentIds = new Set(existing.components)
    for (const component of ir.components) {
      irComponents.set(component.id, component)
      componentIds.add(component.id)
    }
    irModules.set(moduleId, { ...existing, components: Array.from(componentIds) })
  }

  function recordStoreIr(moduleId: string, store: GeaIrStore): void {
    const existing = irModules.get(moduleId) ?? { id: moduleId, file: moduleId, components: [], stores: [] }
    const storeIds = new Set(existing.stores)
    irStores.set(store.id, store)
    storeIds.add(store.id)
    irModules.set(moduleId, { ...existing, stores: Array.from(storeIds) })
  }

  function recordHostCapabilities(source: string): void {
    if (/\bfetch\s*\(/.test(source)) hostCapabilities.add('fetch')
    if (source.includes('https://')) hostCapabilities.add('https')
    if (/\bApps\s*\./.test(source)) hostCapabilities.add('apps')
    if (/\b(?:BLE|BLEServer)\b|\bgea_embedded_ble_|\b__gea_embedded_ble_/.test(source)) hostCapabilities.add('ble')
    if (/\bWiFi\s*\./.test(source)) hostCapabilities.add('wifi')
    if (/\b(?:Accelerometer|accelerometer)\s*\.|\bgea_embedded_imu_/.test(source)) hostCapabilities.add('imu')
    if (/\baudioContext\s*\.|\b__gea_audioContext\b|\b__gea_Audio\b/.test(source)) hostCapabilities.add('audio')
    if (/\bscreen\s*\./.test(source)) hostCapabilities.add('screen')
    if (/\b__gea_embedded_image\b/.test(source)) hostCapabilities.add('image')
    if (/\b__gea_embedded_touch\b/.test(source)) hostCapabilities.add('touch')
    if (/\bdocument\s*\./.test(source)) hostCapabilities.add('dom')
  }
}

interface StaticModuleShape {
  readonly specifiers: readonly string[]
  readonly exportsByLocalName: ReadonlyMap<string, ReadonlySet<string>>
}

function collectStaticModuleShape(source: string): StaticModuleShape {
  const specifiers = new Set<string>()
  const exportsByLocalName = new Map<string, Set<string>>()
  const addExport = (localName: string, exportName: string): void => {
    const names = exportsByLocalName.get(localName) ?? new Set<string>()
    names.add(exportName)
    exportsByLocalName.set(localName, names)
  }

  try {
    const ast = parseModule(source)
    for (const statement of ast.program.body) {
      if (
        (statement.type === 'ImportDeclaration' ||
          statement.type === 'ExportNamedDeclaration' ||
          statement.type === 'ExportAllDeclaration') &&
        statement.source?.value
      ) {
        specifiers.add(statement.source.value)
      }
      if (statement.type === 'ExportNamedDeclaration') {
        const declaration = statement.declaration
        if (
          (declaration?.type === 'ClassDeclaration' || declaration?.type === 'FunctionDeclaration') &&
          declaration.id
        ) {
          addExport(declaration.id.name, declaration.id.name)
        } else if (declaration?.type === 'VariableDeclaration') {
          for (const declarator of declaration.declarations) {
            if (declarator.id.type === 'Identifier') addExport(declarator.id.name, declarator.id.name)
          }
        }
        if (!statement.source) {
          for (const specifier of statement.specifiers) {
            if (specifier.type !== 'ExportSpecifier') continue
            const localName = specifier.local.name
            const exportName =
              specifier.exported.type === 'Identifier' ? specifier.exported.name : specifier.exported.value
            addExport(localName, exportName)
          }
        }
      } else if (statement.type === 'ExportDefaultDeclaration') {
        const declaration = statement.declaration
        if ((declaration.type === 'ClassDeclaration' || declaration.type === 'FunctionDeclaration') && declaration.id) {
          addExport(declaration.id.name, 'default')
        } else if (declaration.type === 'Identifier') {
          addExport(declaration.name, 'default')
        }
      }
    }
  } catch {
    // The component transform owns syntax diagnostics. An unparseable module
    // publishes no root-renderer authority, so the downstream protocol remains
    // fail-closed instead of guessing an identity.
  }

  return {
    specifiers: [...specifiers].sort(),
    exportsByLocalName: new Map(
      [...exportsByLocalName].map(([localName, exportNames]) => [localName, new Set([...exportNames].sort())]),
    ),
  }
}

/** Logical source coordinates are relative to the project, never to its checkout. */
async function collectLogicalModuleRoutes(input: {
  readonly entries: readonly string[]
  readonly root?: string
  readonly moduleShapes: ReadonlyMap<string, StaticModuleShape>
  readonly resolveModule: (specifier: string, importer: string) => Promise<string | null>
}): Promise<ReadonlyMap<string, ReadonlySet<string>>> {
  let root = input.root ?? (input.entries[0] ? dirname(input.entries[0]) : '/')
  if (!input.root) {
    while (input.entries.some((entry) => relative(root, entry).startsWith('../'))) root = dirname(root)
  }
  const routes = new Map<string, Set<string>>()
  const owners = new Map<string, string>()
  const pending: string[] = []
  const add = (moduleId: string, fallback: string | null): void => {
    moduleId = cleanRollupModuleId(moduleId)
    if (routes.has(moduleId)) return
    const local = relative(root, moduleId).replace(/\\/g, '/')
    // Resolved project identities make aliases converge without collapsing
    // unrelated modules onto the same package-root or entry-root coordinate.
    const route = !local.startsWith('../') && !moduleId.startsWith('\0') ? `/${local}` : fallback
    if (!route) return
    const owner = owners.get(route)
    if (owner && owner !== moduleId) throw new Error(`Ambiguous Gea renderer module coordinate: ${route}`)
    owners.set(route, moduleId)
    routes.set(moduleId, new Set([route]))
    pending.push(moduleId)
  }
  for (const entry of input.entries) add(entry, `/${relative(root, entry).replace(/\\/g, '/')}`)
  // Visit each resolved module once: a cyclic import through an alias must not
  // generate an unbounded family of longer and longer textual routes.
  while (pending.length > 0) {
    const moduleId = pending.shift()!
    const route = [...routes.get(moduleId)!][0]!
    for (const specifier of input.moduleShapes.get(moduleId)?.specifiers ?? []) {
      const target = await input.resolveModule(specifier, moduleId)
      if (!target) continue
      const relativeImport = specifier.startsWith('./') || specifier.startsWith('../')
      const fallback = relativeImport
        ? posix.join(posix.dirname(route), specifier)
        : specifier.startsWith('/')
          ? null
          : `/@modules/${specifier}`
      add(target, fallback)
    }
  }
  return routes
}

function attachRootRendererAuthority(
  component: GeaIrComponent,
  logicalRoutes: ReadonlyMap<string, ReadonlySet<string>>,
  moduleShapes: ReadonlyMap<string, StaticModuleShape>,
): GeaIrComponent {
  const moduleId = cleanRollupModuleId(component.module)
  const routes = logicalRoutes.get(moduleId)
  const exportNames = moduleShapes.get(moduleId)?.exportsByLocalName.get(component.exportName)
  if (!routes?.size || !exportNames?.size) return component

  const candidates = [...routes].flatMap((moduleSpecifier) =>
    [...exportNames].map((exportName) => ({ moduleSpecifier, exportName })),
  )
  candidates.sort((left, right) => {
    const leftOwnName = left.exportName === component.exportName ? 0 : 1
    const rightOwnName = right.exportName === component.exportName ? 0 : 1
    return (
      leftOwnName - rightOwnName ||
      left.moduleSpecifier.length - right.moduleSpecifier.length ||
      `${left.moduleSpecifier}#${left.exportName}`.localeCompare(`${right.moduleSpecifier}#${right.exportName}`)
    )
  })
  const coordinate = candidates[0]!
  const digest = createHash('sha256')
    .update(`${coordinate.moduleSpecifier}\u0000${coordinate.exportName}`)
    .digest('hex')
  return {
    ...component,
    rootRendererAuthority: {
      component: coordinate,
      rendererResourceId: `gea-renderer:v1:${digest}`,
    },
  }
}

type GeaRollupBundle = Record<
  string,
  {
    type: string
    fileName?: string
    isEntry?: boolean
    facadeModuleId?: string | null
    modules?: Record<string, unknown>
  }
>

function entryFacadeModuleIds(bundle: GeaRollupBundle): string[] {
  return Object.values(bundle)
    .filter((item) => item.type === 'chunk' && item.isEntry && item.facadeModuleId)
    .map((item) => cleanRollupModuleId(item.facadeModuleId!))
    .sort()
}

function renderedModuleIds(bundle: GeaRollupBundle): Set<string> | null {
  const ids = new Set<string>()
  for (const item of Object.values(bundle)) {
    if (item.type !== 'chunk') continue
    if (item.facadeModuleId) ids.add(cleanRollupModuleId(item.facadeModuleId))
    if (item.modules && typeof item.modules === 'object') {
      for (const id of Object.keys(item.modules)) ids.add(cleanRollupModuleId(id))
    }
  }
  return ids.size > 0 ? ids : null
}

function cleanRollupModuleId(id: string): string {
  return id.split('?')[0] ?? id
}

function geaIrEntryFromBundle(bundle: GeaRollupBundle): string | null {
  const entries = Object.values(bundle)
    .filter((item) => item.type === 'chunk' && item.isEntry && item.fileName)
    .map((item) => item.fileName!)
    .sort()
  return entries[0] ?? null
}

function geaIrConfiguredEntry(config: ResolvedConfig | null): string {
  const input = config?.build.rollupOptions.input
  if (typeof input === 'string') return input
  if (Array.isArray(input)) return input[0] ? String(input[0]) : ''
  if (input && typeof input === 'object') {
    const firstKey = Object.keys(input).sort()[0]
    return firstKey ? String(input[firstKey]) : ''
  }
  return ''
}

function resolveToFile(base: string): string | null {
  const exts = ['.ts', '.tsx', '.js', '.jsx']
  const indexFiles = exts.map((ext) => resolve(base, 'index' + ext))
  const candidates = [base, ...exts.map((ext) => base + ext), ...indexFiles]
  for (const c of candidates) {
    try {
      if (existsSync(c) && statSync(c).isFile()) return c
    } catch {
      /* skip */
    }
  }
  return null
}

function normalizeImportPath(path: string): string {
  return path.replace(/\\/g, '/')
}

function compilerRuntimePathFromCoreEntry(entry: string): string | null {
  const clean = entry.split('?')[0]
  if (clean.endsWith('/src/index.ts')) return clean.slice(0, -'/src/index.ts'.length) + '/src/compiler-runtime.ts'
  if (clean.endsWith('/dist/index.mjs')) return clean.slice(0, -'/dist/index.mjs'.length) + '/dist/compiler-runtime.mjs'
  return null
}

// Re-derive `virtual:gea-compiler-runtime`'s re-export list from
// compiler-runtime.ts's OWN per-submodule `export {...} from './runtime/x'`
// lines, one output line per input line, with each relative specifier
// rewritten to an absolute path so it resolves correctly regardless of the
// virtual module's own (nonexistent) location.
//
// This exists to match the granularity of the module-graph plugin's
// dead-re-export pruning (`gea-vite-module-graph-plugin.mjs`'s
// `pruneDeadReExports`), which drops one `export ... from '<target>'`
// statement at a time based on whether `<target>` survived Rollup's
// tree-shaking. The real barrel (compiler-runtime.ts) already re-exports each
// name (group) from its own submodule file, so pruning there is correctly
// per-submodule: an app that never touches `conditionalTruthy` gets that one
// line dropped, while every other line survives untouched.
//
// The old static fallback re-exported every name in ONE statement pointing
// at the barrel file itself (`export { conditionalTruthy, ... } from
// '<compiler-runtime.ts path>'`). That collapsed the whole list onto a single
// target: as long as the app used ANY compiler-runtime export, the barrel
// itself stayed live, so the prune pass could never selectively drop just
// `conditionalTruthy` -- the entire block was atomic. geatsc would then chase
// an alias for a name the real barrel had already pruned from its own
// snapshot, and get back `ts.unknownSymbol`: the `binding-blocker:
// unresolved-binding-cell` census row this fixes. Reading and rewriting the
// real file's lines keeps this virtual module byte-for-byte in sync with
// compiler-runtime.ts's structure automatically, instead of via a
// hand-maintained duplicate list that could also just drift on its own.
function compilerRuntimeExportLines(runtimePath: string): string[] | null {
  if (!runtimePath.endsWith('.ts')) return null // built .mjs bundles inline everything into one physical file already -- no sub-module granularity exists to preserve.
  let source: string
  try {
    source = readFileSync(runtimePath, 'utf8')
  } catch {
    return null
  }
  const dir = dirname(runtimePath)
  const lines: string[] = []
  const EXPORT_FROM_RE = /export\s*\{([^}]*)\}\s*from\s*['"](\.[^'"]+)['"]/g
  let match: RegExpExecArray | null
  while ((match = EXPORT_FROM_RE.exec(source))) {
    const names = match[1]
    const relativeSpecifier = match[2]
    const absoluteSpecifier = normalizeImportPath(resolve(dir, relativeSpecifier))
    lines.push(`export {${names}} from ${JSON.stringify(absoluteSpecifier)}`)
  }
  return lines.length > 0 ? lines : null
}

// Only core's source barrel has per-submodule lines to keep; a built bundle
// (or Vite's pre-bundle of it) is re-exported whole from `specifier`.
function compilerRuntimeSource(runtimePath: string, specifier = normalizeImportPath(runtimePath)): string {
  const perSubmoduleLines = compilerRuntimeExportLines(runtimePath.split('?')[0])
  if (perSubmoduleLines) return `${perSubmoduleLines.join('\n')}\n`
  return `export * from ${JSON.stringify(specifier)}\n`
}

function findComponentDeps(code: string, filePath: string): string[] {
  const deps: string[] = []
  const importRegex = /import\s+(?:[\w{},\s*]+)\s+from\s+['"](\.[^'"]+)['"]/g
  let match
  while ((match = importRegex.exec(code)) !== null) {
    const source = match[1]
    const base = resolve(dirname(filePath), source)
    const resolved = resolveToFile(base)
    if (!resolved) continue
    try {
      const depCode = readFileSync(resolved, 'utf8')
      const looksLikeComponent =
        /class\s+\w+\s+extends\s+Component\b/.test(depCode) && depCode.includes('<') && depCode.includes('>')
      if (looksLikeComponent) deps.push(source)
    } catch {
      /* skip */
    }
  }
  return deps
}
