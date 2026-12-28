import { defineConfig } from 'tsdown'
import { geaPlugin } from '../vite-plugin-gea/src/index'

const esmOpts = {
  plugins: [geaPlugin() as any],
  format: 'esm' as const,
  outDir: 'dist',
  sourcemap: true,
  dts: { build: true },
  target: 'es2022' as const,
  platform: 'browser' as const,
  minify: true,
  define: {
    'import.meta.hot': 'undefined',
    'import.meta.url': '""',
    // See `runtime/page.ts`: only the file a page loads with no build names it.
    __GEA_PAGE__: 'undefined',
  },
  hash: false,
  fixedExtension: true,
  // One output file for each module. A page takes what it uses of the
  // runtime: its bundler drops a module nothing imports from, and can only
  // do that when the module is a file of its own. Merged into chunks, the
  // modules that register a part of the runtime keep all of it in a build.
  unbundle: true,
}

// The files a page loads with no build have every part of the runtime: see
// `runtime/page.ts` for the names.
const everyPart = Object.fromEntries(
  [
    'OBSERVE',
    'HELD',
    'CLOSED',
    'SILENT',
    'METHODS',
    'STORE_CLASS',
    'ARRAY_STORES',
    'FIELD_ROWS',
    'AFTER_RENDER',
    'SSR',
    'SLOTS',
    'TOLD',
    'WRITES',
    'LATE',
    'ARRAY_CHANGES',
  ].map((part) => [`__GEA_${part}__`, 'true']),
)

// What `gea-router.js` takes from the `gea` global of `gea-runtime.js`: the
// classes an application uses, and the parts of the runtime that keep what
// was read and tell of what was written (`forRouter` in
// `runtime-only-browser.ts`), as the modules of the router and the binding
// helpers they use import them. The page has one runtime, and the router
// file holds the router only.
const browserRouterExternals = ['../store', '../runtime/component', 'store', 'runtime/component']
const browserRouterRuntime = ['../runtime/store-base', '../runtime/subscribe', '../runtime/bind', './bind']
export default defineConfig([
  {
    entry: {
      index: 'src/index.ts',
      'compiler-runtime': 'src/compiler-runtime.ts',
      'jsx-runtime': 'src/jsx-runtime.ts',
      'jsx-dev-runtime': 'src/jsx-dev-runtime.ts',
      router: 'src/router-entry.ts',
      // The SSR bridge reaches into the store runtime, so it is built with
      // it: a copy of its own would keep a state of its own.
      ssr: 'src/ssr.ts',
    },
    ...esmOpts,
    clean: true,
  },
  {
    entry: {
      'gea-runtime': 'src/runtime-only-browser.ts',
    },
    format: 'iife',
    globalName: 'gea',
    outDir: 'dist',
    clean: false,
    minify: true,
    sourcemap: true,
    target: 'es2022',
    platform: 'browser',
    define: {
      'import.meta.hot': 'undefined',
      'import.meta.url': '""',
      // See `runtime/page.ts`.
      __GEA_PAGE__: 'true',
      ...everyPart,
    },
    hash: false,
    outputOptions: {
      exports: 'named',
      entryFileNames: '[name].js',
    },
  },
  {
    entry: {
      'gea-router': 'src/router-entry.ts',
    },
    format: 'iife',
    globalName: 'geaRouter',
    outDir: 'dist',
    clean: false,
    minify: true,
    sourcemap: true,
    target: 'es2022',
    platform: 'browser',
    define: {
      'import.meta.hot': 'undefined',
      'import.meta.url': '""',
      __GEA_PAGE__: 'true',
      ...everyPart,
    },
    deps: {
      neverBundle: [...browserRouterExternals, ...browserRouterRuntime],
    },
    hash: false,
    outputOptions: {
      exports: 'named',
      entryFileNames: '[name].js',
      globals: (id: string) => (/\/runtime\/(store-base|subscribe|bind)$/.test(id) ? 'gea.forRouter' : 'gea'),
    },
  },
])
